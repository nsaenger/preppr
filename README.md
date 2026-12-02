# Preppr

Inventory management for preppers: food, utilities, equipment, tools, weapons and ammunition, across any number of storages. Web app plus an Android app (Capacitor).

**Local-first and private by default.** All data lives encrypted on the user's device. Nothing leaves the device unless the user explicitly opts in.

---

## 1. Core principles

These rules override convenience. Every feature must comply.

1. **Local-first.** The app is fully functional offline with no account and no server.
2. **Encrypted at rest.** All user data (inventories, items, catalog, settings) is stored encrypted on the device.
3. **Nothing leaves the device without consent.** No network request carrying user data happens unless the user enabled it: either globally (cloud sync) or per action (single catalog lookup).
4. **Opt-out at any time.** Cloud sync can be disabled in settings at any time. Disabling stops all sync traffic immediately.
5. **Zero-knowledge server.** Synced data is end-to-end encrypted on the device. The Preppr server stores ciphertext only and can never read inventories or vault keys.
6. **Least privilege.** Shared vault members can only decrypt the categories they were granted (§2.10).
7. **No telemetry, no third-party trackers, no analytics.** This includes framework analytics (e.g. `NG_CLI_ANALYTICS=false`).

---

## 2. Features

### 2.1 Inventories

- A user can create, rename, archive and delete multiple **inventories** (storages), e.g. "Basement", "Bug-out bag", "Cabin".
- Every item stock belongs to exactly one inventory.
- Views and summaries can be filtered to **all** or a **selection** of inventories.

### 2.2 Items and stock

- An **item** describes a kind of thing (name, category, barcode, unit, category-specific data).
- A **stock entry** is a quantity of an item in an inventory. It can carry optional batch data such as expiry date or notes.
- Primary actions are **Store** (add quantity) and **Take out** (remove quantity).
- **Location:** a stock entry can record where it sits within a storage, e.g. "Shelf 2 / Bin B".
- **Photos:** items and stock entries can have photos. They are stored encrypted like all other data, and only synced if cloud sync is on.
- **Units:** each item has a unit (piece, can, g, kg, ml, l, …). Compatible units convert automatically (g↔kg, ml↔l). An item can also define a package size, e.g. "1 can = 400 g".

### 2.3 Categories

Default categories:

| Category    | Features (traits)                         |
|-------------|-------------------------------------------|
| Food        | Nutrition, Expiry                         |
| Water       | Water, Expiry                             |
| Medical     | Expiry, Consumption                       |
| Hygiene     | Consumption                               |
| Communication / Power | Consumption (batteries, fuel)   |
| Utilities   | Expiry (optional)                         |
| Equipment   | —                                         |
| Tools       | —                                         |
| Weapons     | Serial number, Maintenance, Permit, Sensitive |
| Ammunition  | Caliber, round count, Sensitive           |

- Users can create, rename and delete their own categories.
- Categories are not only labels. They enable features through **traits**. A trait adds fields to items and contributes to summaries. Custom categories choose which traits they use.
- Initial traits:
  - **Nutrition:** per-unit kcal, carbohydrates, sugars, fat, saturated fat, protein, fiber, salt. Used for sums and "Food left".
  - **Expiry:** best-before or expiry date per stock entry, with warnings for items about to expire.
  - **Serial number:** an identifier per stock entry.
  - **Caliber:** a caliber field. Round counts are summed per caliber.
  - **Water:** litres per unit. Used for "Water left" (§2.5).
  - **Consumption:** a daily use rate, either per person or fixed. Gives "days left" for any consumable, such as fuel, batteries, medicine or pet food (§2.5).
  - **Maintenance:** a maintenance log (date, action, note) and an optional interval with reminders.
  - **Permit:** a permit or licence reference with an expiry date and reminders.
  - **Sensitive:** the user must enter the passphrase (or use biometrics) again before the category's content is shown (§2.18).
- New features should be implemented as traits, not as hard-coded category checks.

### 2.4 Nutrition summary

- Sums all nutritional values (kcal, carbs, sugars, fat, protein, …) across all or selected inventories.
- Updates live as stock changes.

### 2.5 Household and "Food left"

- In settings the user enters the group size: **number of adults and number of children**.
- Daily needs are based on average reference values per group, for example:
  - adult about 2,000–2,500 kcal/day
  - child about 1,400 kcal/day
- The reference values are configurable in settings.
- **Food left** = available nutrition ÷ the group's daily need. It is shown in days, overall (kcal) and per macronutrient, so the limiting nutrient is visible.
- **Water left** = stored litres ÷ (people × daily water need). The default need is 3 l per person per day for drinking and basic hygiene, and it is configurable.
- **Days left per consumable:** every item with the Consumption trait shows its own days left, e.g. fuel, batteries or medication.
- **Household details:**
  - Optional allergies and diets per household member, e.g. gluten-free, vegetarian or nut allergy. Items with matching properties are flagged, and "Food left" can be shown for the foods that member can eat.
  - **Pets:** pets with their own daily needs, covered by pet-food items with the Consumption trait.
- All of these work for all or selected inventories.

### 2.6 Barcode scanning and catalog

- Items with a barcode are added by scanning it (camera on Android and in the browser).
- The **catalog** is a local, encrypted database mapping barcode → item template (name, category, unit, trait data such as nutrition).
- **Known barcode:** after a scan, the user only taps **Store** or **Take out** and confirms the quantity.
- **Unknown barcode:**
  1. If cloud services are **disabled**, the user is asked: *"Search the Preppr server for this barcode?"* Only on approval is that single barcode looked up. A hit is saved to the local catalog.
  2. If cloud services are **enabled**, the server lookup happens automatically.
  3. If there is no hit or the user declines, the user enters the item manually. It is saved to the local catalog for future scans.
- A server lookup sends only the barcode. No inventory data and no identifiers beyond what the request needs are sent.
- Items without a barcode can be added manually and optionally saved as catalog entries.
- **Server catalog source:** seeded from Open Food Facts plus Preppr's own entries. Open Food Facts data is under the ODbL licence, so the app shows attribution, and the derived catalog data stays under the same licence.
- **Contributions (opt-in):** a user can submit a manually created catalog entry to the server catalog. They are asked each time, and only the item template is sent (barcode, name, category, unit, nutrition), never stock data. Submissions are reviewed before they become public.

### 2.7 Local account

- On first start, the user creates a **local account**: a display name and a passphrase. Biometric unlock on Android is optional.
- The account is created entirely on the device. No email and no server are involved.
- Creating it generates the account's **key pair**, which is used to receive vault keys from other users (§2.9). The private key is stored encrypted under the passphrase-derived key.
- The account is only registered on a server once cloud sync is enabled. The server receives the public key and an opaque account id. The private key never leaves the device unencrypted. An optional encrypted key backup for moving to a new device is unlocked with the passphrase.
- **Server login:** the server has no passwords. A device proves it is the account by signing a server-issued challenge with the account's private key, and receives a short-lived session token.
- **Account deletion:** a user can delete their server account at any time. This removes their public key, sessions, memberships and wrapped keys. Vaults they own follow the owner rules in §2.9.

#### Server selection (login screen)

- The login screen has a **server dropdown**:
  - **Local:** no server, nothing leaves the device.
  - **Prepper Server:** the official Preppr server.
  - **Self-Hosted:** the app asks for the server URL. It must be HTTPS, and the app checks it with `/health` before saving.
- **Local** is preselected, unless the user has opted in to cloud sync. Then the server they synced with is preselected.
- Choosing **Prepper Server** or **Self-Hosted** is the opt-in to cloud sync (§2.8), and shows the same consent dialog.
- The selected server is also used for catalog lookups (§2.6). In **Local** mode, the single-lookup prompt names the server it will ask: the Prepper Server by default, or a self-hosted URL set in settings.
- **Switching servers** for an existing vault is not a live migration:
  1. The vault is uploaded to the new server.
  2. The old server copy can be deleted, with the wipe options from §2.8.
  3. Members must be shared again in person.
- **Self-hosting** uses the same Docker images and `compose.deploy.yml` as the official server.

### 2.8 Vaults and cloud sync (opt-in)

- All of a user's data (inventories, categories, items, stock, catalog) lives in a **vault**. Before sync is enabled, that is a local-only vault.
- Cloud sync is off by default. **Enabling it** in settings registers the account and uploads the user's vault to the Preppr server. The user becomes the vault's **owner and admin**.
- Sync keeps the vault in step across the user's devices and with all members.
- All vault data is encrypted on the device before upload. The server stores opaque blobs plus the minimal metadata needed for sync and access control (ids, versions, timestamps, key ids, member list).
- Sync can be disabled at any time, which stops all traffic immediately. When the owner disables sync:
  1. They choose whether to delete the vault from the server. Deleting it ends access for all members.
  2. They are also asked whether to **request deletion of the vault's local copies on the other members' devices**.
- **Remote deletion is best effort and cannot be guaranteed:**
  - The server keeps a minimal **wipe marker** (vault id only, no data) after deleting the vault.
  - Each member's app deletes its local copy of that vault the next time it goes online, then confirms.
  - The marker is removed once all members have confirmed, or after a retention period (default 90 days).
  - Devices that never come online again, or modified clients, keep their copy.
  - Sending the wipe request is the owner device's last sync action, so the owner gets no confirmation afterwards.
  - The UI must say this clearly before the owner confirms.
- A user can be a member of several vaults, e.g. their own and a family vault. The app shows which vault each inventory belongs to.

### 2.9 Sharing a vault (in person only)

Vault keys are **only ever handed over in person**, via a QR code. There are no invite links, no join requests over the server and no remote key exchange.

- **Requirement:** cloud sync must be enabled. Without it, "Share vault" is disabled.
- **Flow:**
  1. The admin taps **Share vault** and sets the new user's permissions (§2.10): role, categories, storages and access type.
  2. The admin's device sends these permissions to the server, which creates a **pending share**. This must succeed before a QR code is shown, because otherwise the server would refuse the new user's requests.
  3. The device shows a **QR code** containing:
     - the vault id and server share id
     - a one-time share secret
     - the permissions
     - the vault keys the new user is allowed to have (§2.10)
  4. The new user scans the QR code with their Preppr app while both people are together. Their device stores the keys in its encrypted store and redeems the share on the server.
  5. When redeeming, the new user's device registers its account public key and authenticates it with the share secret, so the admin's device can verify it. The server marks the share as used and the member as *active*.
- **QR safety:**
  - The QR code is single-use and expires after a short time (default 10 minutes).
  - It is shown only on screen and is never saved, exported or shared through the system share sheet. On Android, screenshots of that screen are blocked (`FLAG_SECURE`).
  - The admin can cancel a pending share at any time.
  - A photographed QR code is useless once it has been redeemed or has expired: the server only serves data to the redeemed member account.
- **Roles:**
  - **Admin:** has all keys and all storages, and manages members and permissions. The owner is the first admin and can make other members admins (in person, via the same flow).
  - **Member:** has access only to what was granted.
- **Owner succession:**
  - A vault with only one admin is at risk: if that admin loses their device or passphrase, nobody can manage the vault, share it or rotate keys.
  - The app strongly recommends a **second admin** as soon as a vault is shared, and warns on the vault screen while there is only one.
  - The owner can **hand over ownership** to another admin, in person via QR confirmation.
- **Changing permissions:**
  - Granting more access delivers the additional keys to the member's verified public key from step 5.
  - Removing access triggers key rotation (§2.11).
- **Leaving:** members can leave a vault at any time. Their local copy of that vault is deleted.

### 2.10 Permissions

For each shared user, the admin sets:

| Setting     | Values                                                                 |
|-------------|------------------------------------------------------------------------|
| Role        | admin, member                                                          |
| Categories  | which categories the user can see, e.g. hide *Ammunition* from children's or friends' accounts |
| Storages    | which inventories (storages) the user can access                       |
| Access type | **read**, or **read/write**. Read/write is required to store items, take items out and add new items. |
| Local copy  | on or off. Must be set before sharing (§2.12).                         |

- **Permissions are stored twice:**
  - inside the vault, encrypted, as the source of truth for the clients
  - on the server, as the access list the server uses to **block requests**
- **Server enforcement:**
  - The server rejects reads of blobs from storages or categories that were not granted.
  - It rejects any write from read-only members.
  - Every blob therefore carries opaque storage and category ids as metadata.
- **Cryptographic enforcement of categories:**
  - Each category has its own **category key**. Items and stock entries are encrypted with the key of their category.
  - A **vault base key** encrypts shared structure such as inventories and vault settings.
  - The QR code contains the base key plus only the keys of the granted categories. A hidden category, including its name, cannot be decrypted even if the server were bypassed.
- Storage restrictions are enforced by the server only.
- Summaries such as nutrition and "Food left" only include data the user can access.

### 2.11 Removing members and key rotation

- Removing a storage from a member's grants takes effect immediately on the server and needs no rotation.
- When a member is removed, or loses access to a category, every key that member held is **rotated**:
  1. The admin's device generates new keys.
  2. It decrypts all affected data and re-encrypts it with the new keys.
  3. It uploads the re-encrypted data and distributes the new keys to the remaining members, wrapped with their public keys.
  4. The server deletes the old blobs and the removed member's wrapped keys.
- Until rotation finishes, the vault is marked *rotating*. Writes to the affected categories wait so that no data is encrypted with old keys.
- Rotation re-encrypts the changelog entries (§2.13) as well as the current state.
- **Limitation:** data a removed member already synced to their device stays readable to them. Rotation protects all **future** data and the server copy. The UI must state this when an admin removes a member.

### 2.12 Local vault copies

- Local duplication is a **per-member setting**. The admin chooses it in the Share vault dialog **before** the QR code is generated, and it is part of the permissions.
  - **Local copy on:** the member's device keeps a full, encrypted local copy of everything they are granted. It works offline, and offline changes sync back later (§2.13).
  - **Local copy off:** the member works only against the server's vault. Data is fetched on demand and held in memory for the session only, never persisted. This member needs to be online, and changes cannot be made offline.
- Example: person A gets a local copy, while person B only has access to the server's vault.
- **Turning the setting off later** removes the server permission immediately and sends a best-effort wipe request for the local copy, the same as in §2.8.
- **Turning it on later** requires sharing again in person.
- Admins always have a local copy.

### 2.13 Changelog, merging and recovery

- **Every change** to a vault is recorded as an entry in the vault's **changelog**: create, update, delete, store and take out. The changelog is the source of truth, and the current vault state is derived from it.
- **Entries:**
  - Entries are indexed and ordered by **timestamp**. The timestamp is a hybrid logical clock (wall clock plus counter), so clock skew between devices and identical times still give a single, stable order. Ties are broken by entry id.
  - Each entry carries its author, the affected record, its category and storage ids, and an encrypted payload. Payloads are encrypted with the category key or the base key, so the server and unauthorized members cannot read them.
- **Rebuild:** a vault can be rebuilt at any time by applying the whole changelog in order. This is how a corrupted local or server state is recovered. Clients may keep snapshots to speed up loading, but a snapshot never replaces the changelog.
- **Merging:**
  - When a local copy and the server differ, the client tries to merge them.
  - Changes made on an offline local copy are inserted into the changelog at their original timestamps. The affected state is then rebuilt from the earliest inserted entry onward.
  - Conflicting field edits are resolved by "newer timestamp wins".
  - Store and take-out entries are **quantity deltas** (+3, −2), not absolute values, so concurrent offline stock changes from several members all apply instead of overwriting each other.
  - Once online, a device uploads its new entries, and every other copy picks them up on its next sync. All copies converge to the same state.
- **Visibility:**
  - **Only vault admins** can see the changelog in the UI.
  - Members' devices still receive the entries for their granted categories and storages, because they need them to build their state, but the changelog is not shown to them.
- **Admin corrections:**
  - Admins can edit or delete changelog entries, for example to remove false or erroneous entries.
  - The vault is then rebuilt from the earliest affected entry on every copy at its next sync.
  - Each correction is itself recorded in an admin-only **correction log** (who, when and what changed), so corrections stay traceable.
- **Server role:** the server stores and orders entries and enforces permissions using the entries' metadata (category, storage, author's write access). It cannot read payloads and does not merge. All merging happens on the clients.
- **Compaction:**
  - To keep the changelog from growing forever, an admin device periodically writes an encrypted **checkpoint**: the full state at a given timestamp.
  - Entries older than the retention window (default 12 months) that lie before a checkpoint can then be removed.
  - A rebuild starts from the newest checkpoint and applies the entries after it.
  - Offline changes timestamped before the newest checkpoint are still accepted: the rebuild starts from the previous checkpoint instead.
- **Versioning:** every encrypted record, changelog entry and checkpoint carries a **format version**. Clients can read all older versions and upgrade them when they write. A client that meets a newer version than it understands asks the user to update the app instead of guessing.

### 2.14 Expiry and rotation

- A **"use first" list** shows stock ordered by expiry date (first expired, first out).
- **Reminders** use local notifications on the device. There is no push server, so nothing leaves the device.
  - The warning lead time is configurable per category, e.g. 30 days for food and 90 days for medicine.
  - Maintenance and permit dates (§2.3) use the same mechanism.
- **Rotation suggestions:** items close to expiry are suggested for use, together with a matching restock entry for the shopping list (§2.15).

### 2.15 Stock targets and shopping list

- **Targets** can be set per item (e.g. "min. 20 cans") or per category as days of supply (e.g. "Food: 30 days for the household").
- The dashboard shows how far each target is met.
- A **shopping list** is generated from the missing amounts and expiring stock. It can be ticked off while shopping, and ticked items go straight into stock.

### 2.16 Printable reports

- A paper copy still works when the power or the phone is gone. The app generates **printable PDF reports**, created on the device:
  - full inventory per storage
  - expiry list
  - "Food / Water left" summary
  - checklists per storage, e.g. for a bug-out bag
- Reports respect permissions and the Sensitive trait: sensitive categories are left out unless the user includes them and confirms again.

### 2.17 Backup and recovery

- **Encrypted export:** a single backup file holding all local vaults, the catalog and settings, encrypted with the passphrase or the recovery key. It can be created manually or on a schedule, e.g. weekly to a user-chosen folder.
- **Import** restores a backup onto a new or wiped device.
- **Recovery key:**
  - At account setup the app generates a recovery key, shown once and offered as a printable sheet.
  - It can unlock the data if the passphrase is forgotten.
  - The app explains that without the passphrase or the recovery key, the data cannot be recovered by anyone.
- **Reminder:** a local-only user who hasn't made a backup in a while gets a reminder (default every 30 days).

### 2.18 App lock and duress features

- **Auto-lock** after a configurable idle time (default 5 minutes) and whenever the app goes to the background. It is unlocked with the passphrase or biometrics.
- **Privacy screen:** the app's contents are hidden in Android's recent-apps view, and on the web when the tab is hidden.
- **Sensitive categories** (§2.3) ask for the passphrase or biometrics again before showing content.
- **Duress features (optional, off by default):**
  - **Panic wipe:** an emergency action, or a dedicated wipe passphrase, that immediately deletes all local data and keys. It needs a confirmation and cannot be undone.
  - **Decoy passphrase:** opens a separate, harmless inventory. From the outside it is indistinguishable from the real one.
- Both duress features never contact a server, so using them leaves no network trace.

### 2.19 Localization and units

- Translations (i18n) are built in from the start. English and German are the first languages.
- Metric units are the default. Date and number formats follow the device locale.

---

## 3. Security model

| Concern            | Approach                                                                 |
|--------------------|--------------------------------------------------------------------------|
| Data at rest (web) | IndexedDB. Every record encrypted with AES-GCM (WebCrypto).              |
| Data at rest (Android) | The same encrypted store. The key is wrapped by the Android Keystore (biometric or device-credential unlock optional). |
| Key derivation     | The data key is random. It is wrapped by a key derived from the user's passphrase (Argon2id, or PBKDF2 as fallback). |
| Unlock             | App lock with passphrase (web) or passphrase/biometrics (Android). The key is held in memory only while unlocked. |
| Account keys       | Each local account has a key pair (X25519 or ECDH P-256). The private key is stored encrypted under the passphrase-derived key. |
| Vault keys         | One random base key plus one key per category (AES-256-GCM). First handed over in person via a single-use, expiring QR code (§2.9). Later updates are encrypted with the member's public key, which was verified during that handover. |
| Sync               | End-to-end encrypted. The server never receives plaintext keys or data. |
| Member trust       | Established in person by scanning the QR code. The member's public key is authenticated with the one-time share secret. |
| Access control     | Permissions are kept in the vault (encrypted) and on the server. The server blocks requests outside a member's grants (§2.10). |
| Revocation         | Removing a member rotates every key they held and re-encrypts the affected data (§2.11). |
| Transport          | HTTPS only. No TLS bypasses.                                             |
| Logging            | Server logs never contain payloads or barcodes linked to accounts.       |
| Server auth        | No server passwords. The device signs a challenge with the account key and gets a short-lived session token (§2.7). |
| Abuse protection   | Rate limits per IP and per account on auth, share redemption, catalog lookups and uploads. Size limits on blobs. |
| Crypto library     | Only audited libraries: libsodium (e.g. `libsodium-wrappers`) and/or WebCrypto. No home-made cryptographic primitives or protocols. Every crypto routine in `packages/core` is tested against known test vectors. |
| Threat model       | Kept in `docs/threat-model.md` and updated with every security-relevant change. It covers a lost or stolen device, a curious or compromised server, removed members, a photographed QR code, and coercion (§2.18). |

Losing the passphrase means losing the data unless an encrypted backup or the recovery key exists (§2.17). The UI must say this clearly at setup.

---

## 4. Architecture

pnpm monorepo, TypeScript throughout.

```
apps/
  web/        Angular + Tailwind SPA; also the Capacitor shell for Android (apps/web/android)
  api/        Node API: auth, encrypted sync storage, catalog lookup
packages/
  core/       Shared domain: types, traits, nutrition math, crypto helpers, DB migrations (server)
```

- **Frontend:** Angular, Tailwind. Offline-first PWA on the web, Capacitor for Android (Android only, no iOS).
- **Local storage layer:** one storage interface in `apps/web` with encryption built in. Every feature goes through it, and nothing writes plaintext to storage.
- **Barcode:** Capacitor ML Kit barcode scanner on Android, and a camera-based web scanner in the browser.
- **Server:** Node API, Postgres (sync blobs, accounts, public catalog), Redis only if needed. The same images run the official Prepper Server and self-hosted instances, so there are no features that only the official server has.
- **Reports:** PDFs are generated on the device. No server-side rendering.
- **i18n:** all UI strings go through the translation layer from the start. No hard-coded user-facing text.
- **Domain logic** (traits, nutrition sums, Food-left calculation) lives in `packages/core` and is unit tested.

### Data model (conceptual)

```
Account     { id, displayName, publicKey }               // private key only on device, encrypted
Vault       { id, ownerId, baseKeyId, state: active|rotating }
Member      { vaultId, accountId, role: admin|member, access: read|readwrite, localCopy, status: active|removed }
ChangeEntry { id, vaultId, seq, hlcTimestamp, authorId, categoryId?, inventoryId?, keyId, formatVersion, payload (encrypted: recordId, op, data) }
Correction  { id, vaultId, adminId, timestamp, entryId, action: edit|delete, before, after (encrypted) }
Grant       { vaultId, accountId, kind: category|inventory, targetId }
Share       { id, vaultId, permissions, expiresAt, redeemedBy?, status: pending|redeemed|cancelled|expired }
WrappedKey  { vaultId, accountId, keyId, ciphertext }   // key update sealed to a member's verified public key
Inventory   { id, vaultId, name, archived }
Category    { id, vaultId, keyId, name, builtIn, traits[] }
Item        { id, categoryId, name, unit, packageSize?, barcode?, traitData, photoIds[], target? }
StockEntry  { id, itemId, inventoryId, quantity, location?, expiry?, serial?, note?, photoIds[] }
CatalogItem { barcode, name, categoryId, unit, traitData, source: local|server }
Checkpoint  { vaultId, hlcTimestamp, formatVersion, state (encrypted) }
Settings    { household {adults, children, members[{diet, allergies}], pets[]}, dailyNeeds, waterPerPerson,
              server: local|prepper|selfhosted, serverUrl?, catalogServerUrl?, lock {idleMinutes},
              duress {panicWipe, decoy}, reminders, locale }
```

Every persisted record also carries `formatVersion` (§2.13).

---

## 5. Design

Militaristic, tactical, slightly futuristic but practical. Think of a dense HUD or command-console dashboard.

- **Palette** (theme tokens, single source of truth):
  - background `#0b0f0a` (near-black green)
  - surfaces `#141a12`, `#1c2418` (dark olive)
  - lines and hatching `#2a3322`
  - primary highlight `#f5b800` (tactical yellow)
  - text and borders `#e8e8de` (off-white)
  - dim text `#8a9078`
- **Shape:** square corners, thin 1–2px outlines, nested framed panels. No shadows, gradients or blur.
- **Texture:** diagonal hatch stripes on empty and inactive areas. Small corner markers and dot nodes.
- **Type:** all-caps, condensed technical or monospace font. Large titles with small, dense labels and codes.
- **Components:**
  - solid-yellow tag blocks on black cards
  - ring gauges (e.g. days of food left)
  - bar meters (nutrients, stock levels)
  - outlined list buttons
  - a status header strip
- **Mobile:** the same language, collapsed to a single column with large touch targets. Scan is the primary action.

---

## 6. Development

```bash
pnpm install
pnpm dev:web      # Angular dev server
pnpm dev:api      # API (only needed for sync/catalog work)
pnpm typecheck
```

Android:

```bash
pnpm --filter @preppr/web exec cap add android   # first time only
pnpm android:sync                                # build web + sync into the Android project
```

### Conventions

- Every new feature must state how it respects §1. When in doubt, keep it local.
- Category-specific behaviour is added as a trait (§2.3).
- Prefer unit tests (domain logic in `packages/core`) over e2e tests.
- No new runtime dependency that phones home.
