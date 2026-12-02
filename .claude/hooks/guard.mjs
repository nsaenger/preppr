import { existsSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const WIN = process.platform === 'win32';
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const HOME = homedir();
const HOME_REF = /(^|:)(~|\$HOME|\$\{HOME\})(?=[\\/:]|$)/g;
const fold = (p) => (WIN ? p.toLowerCase() : p);


const SHELL_RULES = [
  [/\bgit\s+(push|pull)\b/, 'pushing and pulling are for the user'],
  [/\bgit\s+clean\b/, 'git clean destroys files'],
  [/\bgit\s+reset\b.*--(hard|merge|keep)/, 'git reset discards work'],
  [/\bgit\s+checkout\b.*\s(--|\.)(\s|$)/, 'git checkout discards work'],
  [/\bgit\s+restore\b(?!.*--staged)/, 'git restore discards work'],
  [/\bgit\s+stash\s+(drop|clear)\b/, 'git stash drop destroys work'],
  [/\bgit\s+branch\b.*\s(-D|--delete\s+--force|--force\s+--delete)\b/, 'git branch -D destroys history'],
  [/\bgit\s+(rebase|filter-branch|filter-repo|update-ref|replace)\b/, 'this rewrites history'],
  [/\bgit\s+commit\b.*--amend/, 'git commit --amend rewrites history'],
  [/\bgit\s+reflog\s+(expire|delete)\b/, 'this destroys history'],
  [/\bgit\s+gc\b.*--prune/, 'this destroys history'],
  [/\bgit\s+config\b|\bgit\s+-c\b|--no-verify|core\.hookspath/i, 'this changes git config or skips hooks'],
  [/\bdocker(-compose|\s+compose)\b.*\s(down|rm)\b.*\s(-v|--volumes)\b/, 'this deletes volumes'],
  [/\bdocker\s+(volume\s+(rm|prune)|system\s+prune|image\s+prune|container\s+prune)\b/, 'this deletes Docker data'],
  [/--privileged|docker\.sock|--pid[=\s]host|--network[=\s]host/, 'this escapes container isolation'],
  [/\b(DROP\s+(TABLE|DATABASE|SCHEMA|TYPE|FUNCTION|INDEX)|TRUNCATE\s)/i, 'destructive SQL'],
  [/\bDELETE\s+FROM\b(?![\s\S]*\bWHERE\b)/i, 'DELETE without WHERE'],
  // Recursive deletes only; a single `rm -f file` is fine.
  [/\brm\s+([^\s;&|]+\s+)*(-\w*[rR]\w*|--recursive)\b/, 'bulk delete'],
  [/\b(Remove-Item|ri)\b.*\s-Recurse\b/i, 'bulk delete'],
  [/\b(rmdir|rd)\s+\/s\b|\bdel\s+\/[sq]\b|\bfind\b.*\s-delete\b|\bxargs\s+.*\brm\b/i, 'bulk delete'],
  [/\b(chmod|chown|icacls|takeown|sudo|su|runas)\s/, 'this changes permissions'],
  [/\b(npm|pnpm|yarn)\s+publish\b|\bgh\s+(pr|issue|release|repo|api)\b/, 'this publishes or sends'],
  [/\b(scp|sftp|rsync|ftp|ssh|nc|ncat|netcat)\s/, 'this sends data off the machine'],
  [/\b(curl|wget|Invoke-WebRequest|iwr|Invoke-RestMethod|irm)\b.*(\s(-T|-d|-F|--data\S*|--upload-file|--form|-InFile|-Body)\s)/, 'this uploads data'],
  [/\b(curl|wget|iwr|irm)\b.*\|\s*(sudo\s+)?(sh|bash|zsh|node|python\d?|pwsh|powershell|iex)\b/, 'this runs code from the internet'],
  [/(^|[;&|(]\s*)(eval|exec|Invoke-Expression|iex)\s/i, 'this hides what runs'],
  [/\b(bash|sh|zsh|dash|cmd|pwsh|powershell)(\.exe)?\s+(-\w*c\b|\/c\b|-Command\b|-EncodedCommand\b|-enc\b|-e\b)/i, 'this hides what runs'],
  [/\b(node|python\d?|perl|ruby|php)(\.exe)?\s+(-e|-c|-p|--eval|--print|-r)\b/, 'this hides what runs'],
  [/\bbase64\b.*(-d|--decode)|FromBase64String/i, 'this hides what runs'],
  [/\bdocker(-compose|\s+compose)\b.*\bconfig\b|\bprintenv\b|^\s*env\s*$|\bGet-ChildItem\s+env:|\bdir\s+env:|\bgci\s+env:/i, 'this prints secrets'],
  [/(^|[\s'"\/\\=<])\.env(\.(?!example\b)[\w.]+)?($|[\s'";|&)])/, 'this touches secrets'],
  [/\.pem\b|\.key\b|credentials\.json|\.ssh\b|\.aws\b|\.npmrc\b/, 'this touches secrets'],
  // ~ and $HOME are expanded and checked per token below; other dirs stay blocked outright.
  [/\$\{?(env:)?(USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|TMPDIR|HOMEPATH)\b|%(USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP)%/i, 'this reaches outside the project'],
  [/\b(mklink|New-Item\b.*SymbolicLink|ln\s+-\w*s)/i, 'links can reach outside the project'],
];

const WRITE_VERB =
    /(^|[\s;|&(])(rm|del|erase|mv|move|ren|rename|cp|copy|tee|touch|truncate|dd|Remove-Item|Move-Item|Rename-Item|Copy-Item|Set-Content|Add-Content|Clear-Content|Out-File|New-Item|git\s+(rm|mv|add\s+-f))\b|\bsed\s+-\w*i|>/i;

// Read-only toolchain areas outside the project.
const TOOLCHAIN = [
  join(HOME, '.nvm'),
  join(HOME, '.npm'),
  join(HOME, '.local', 'share', 'pnpm'),
  join(HOME, '.cache', 'pnpm'),
  join(HOME, '.local', 'state', 'pnpm'),
  ...(WIN ? [] : ['/usr', '/opt', '/bin', '/lib', '/lib64']),
];

function block(reason) {
  console.error(`Blocked by .claude/hooks/guard.mjs: ${reason}. See .claude/CLAUDE.md. This block is final.`);
  process.exit(2);
}

// `2>&1`, `>&2` and `> /dev/null` are not file writes; quoted text is not a redirect.
function isWrite(segment) {
  const cleaned = segment
      .replace(/"[^"]*"|'[^']*'/g, '""')
      .replace(/\d*>&\d*|&?>>?\s*(\/dev\/null|\$null|NUL)\b/gi, '');
  return WRITE_VERB.test(cleaned);
}

// Symlinks are followed, so a link inside the project can't lead out of it.
function real(path) {
  let current = resolve(path);
  const rest = [];
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) break;
    rest.unshift(basename(current));
    current = parent;
  }
  try {
    return join(realpathSync(current), ...rest);
  } catch {
    return resolve(path);
  }
}

function isInside(path, parent) {
  const rel = relative(fold(parent), fold(path));
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

const projectKey = ROOT.replace(/[^A-Za-z0-9]/g, '-');

function isOwnSessionPath(path, sessionId, folder, base) {
  if (!sessionId || !isInside(path, base)) return false;
  const marker = fold(`${sep}${projectKey}${sep}${sessionId}${sep}${folder}`);
  const target = fold(path);
  return target.includes(`${marker}${sep}`) || target.endsWith(marker);
}

function checkAllowedArea(path, sessionId, isRead) {
  if (isInside(path, ROOT)) return;
  if (isOwnSessionPath(path, sessionId, 'scratchpad', real(tmpdir()))) return;
  if (isRead && isOwnSessionPath(path, sessionId, 'tool-results', real(join(HOME, '.claude')))) return;
  if (isRead && TOOLCHAIN.some((dir) => isInside(path, real(dir)))) return;
  block(`${path} is outside the project and this session's scratchpad`);
}

function isSecret(rel) {
  const name = basename(rel);
  return (
      (/^\.env(\..+)?$/.test(name) && name !== '.env.example') ||
      /\.(pem|key)$/.test(name) ||
      name === 'credentials.json' ||
      name === '.npmrc' ||
      /(^|[\\/])\.(ssh|aws)([\\/]|$)/.test(rel)
  );
}

// Write protection only; reading these is fine.
function isProtected(rel) {
  const path = rel.replaceAll('\\', '/');
  const lower = path.toLowerCase();
  return (
      lower === '.claude' ||
      lower.startsWith('.claude/') ||
      lower === '.git' ||
      lower.startsWith('.git/') ||
      lower === '.gitignore' ||
      lower === '.gitattributes' ||
      /^docker-compose[^/]*\.ya?ml$/.test(lower) ||
      (/^database\/migrations\/[^/]+$/.test(lower) && existsSync(join(ROOT, rel)))
  );
}

function checkFile(rawPath, cwd, sessionId, isRead) {
  const path = real(isAbsolute(rawPath) ? rawPath : resolve(cwd, rawPath));
  checkAllowedArea(path, sessionId, isRead);
  if (!isInside(path, ROOT)) return;
  const rel = relative(ROOT, path);
  if (isSecret(rel)) block(`${rel} holds secrets`);
  if (!isRead && isProtected(rel)) block(`${rel} is protected`);
}

function cleanTokens(raw) {
  let token = raw
      .replace(/^['"]|['"]$/g, '')
      .replace(/^\d?>+&?/, '')
      .replace(/^--?[\w-]+=/, '');
  const assignment = /^[A-Za-z_]\w*=/.exec(token);
  if (assignment) token = token.slice(assignment[0].length);
  token = token.replace(HOME_REF, (_, pre) => pre + HOME);
  if (/\$\{?HOME\b|(^|[^\w.-])~[\\/]/.test(token)) block('this reaches outside the project');
  // PATH-style lists: check every entry, but leave URLs like postgres://... whole.
  const isUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(token);
  return assignment && !WIN && !isUrl ? token.split(':') : [token];
}

function checkShell(command, cwd, sessionId) {
  for (const [pattern, reason] of SHELL_RULES) {
    if (pattern.test(command)) block(reason);
  }
  const unredirected = command.replace(/\d*>&\d*|&?>>?\s*(\/dev\/null|\$null|NUL)\b/gi, ' ');
  for (const segment of unredirected.split(/&&|\|\||[;|&\r\n]+/)) {
    const insideContainer = /^\s*docker(-compose|\s+compose)?\s+(.*\s)?exec\b/.test(segment);
    const writes = isWrite(segment);
    const tokens = (segment.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).flatMap(cleanTokens);
    for (const token of tokens) {
      if (!token || /^[a-z][a-z0-9+.-]*:\/\//i.test(token) || /^(\/dev\/null|\$null|NUL)$/i.test(token)) continue;
      const absolute = /^([A-Za-z]:[\\/]|\\\\|\/)/.test(token);
      const climbs = /(^|[\\/])\.\.([\\/]|$)/.test(token);
      if (absolute && insideContainer) continue;
      if (absolute || climbs) {
        checkAllowedArea(real(absolute ? token : resolve(cwd, token)), sessionId, !writes);
      }
    }
    if (writes) {
      for (const token of tokens) {
        if (!token) continue;
        const path = real(resolve(cwd, token));
        if (isInside(path, ROOT) && path !== ROOT && isProtected(relative(ROOT, path))) {
          block(`${relative(ROOT, path)} is protected`);
        }
      }
    }
  }
}

let raw = '';
for await (const chunk of process.stdin) raw += chunk;

let event;
try {
  event = JSON.parse(raw);
} catch {
  block('the hook input could not be read');
}

const input = event.tool_input ?? {};
const tool = event.tool_name ?? '';
const cwd = event.cwd ?? process.cwd();
const sessionId = event.session_id;
const isRead = /^(Read|Glob|Grep|LS)$/.test(tool);

if (typeof input.command === 'string') checkShell(input.command, cwd, sessionId);

for (const key of ['file_path', 'notebook_path', 'path', 'cwd', 'directory']) {
  if (typeof input[key] === 'string' && input[key]) checkFile(input[key], cwd, sessionId, isRead);
}

if (Array.isArray(input.file_paths)) {
  for (const path of input.file_paths) checkFile(String(path), cwd, sessionId, isRead);
}

for (const key of ['pattern', 'glob']) {
  if ((tool === 'Glob' || (tool === 'Grep' && key === 'glob')) && typeof input[key] === 'string') {
    const pattern = input[key];
    if (/^([A-Za-z]:[\\/]|[\\/]|~)/.test(pattern) || /(^|[\\/])\.\.([\\/]|$)/.test(pattern)) {
      block(`the pattern ${pattern} reaches outside the project`);
    }
  }
}

if (typeof input.url === 'string' && /^file:/i.test(input.url)) {
  checkFile(fileURLToPath(input.url), cwd, sessionId, true);
}

process.exit(0);
