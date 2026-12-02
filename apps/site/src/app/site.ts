import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';

interface Entry {
  code: string;
  title: string;
  text: string;
}

interface Risk extends Entry {
  level: 'High' | 'Medium' | 'Low';
  mitigation: string;
}

@Component({
  selector: 'pr-site',
  imports: [DatePipe, NgTemplateOutlet],
  templateUrl: './site.html',
})
export class Site {
  readonly now = signal(new Date());

  readonly nav = [
    ['brief', 'Briefing'],
    ['capabilities', 'Capabilities'],
    ['principles', 'Principles'],
    ['data', 'Your data'],
    ['risks', 'Limits & risks'],
    ['cost', 'Cost'],
    ['status', 'Status'],
  ] as const;

  readonly capabilities: Entry[] = [
    { code: 'INV 01', title: 'Inventories', text: 'Any number of storages: basement, cabin, vehicle, bug-out bag. Record where things sit, down to shelf and bin.' },
    { code: 'CAT 02', title: 'Categories with purpose', text: 'Food, water, medical, hygiene, power, tools, weapons, ammunition, or your own. Categories switch on features such as nutrition, expiry, consumption or maintenance logs.' },
    { code: 'NUT 03', title: 'Food & water left', text: 'Adds up calories and nutrients across your stores and divides by what your household needs. Shows days left and which nutrient runs out first.' },
    { code: 'SCN 04', title: 'Barcode scanning', text: 'Scan a product, tap Store or Take out. Known products live in a catalog on your device. Unknown ones are looked up on the server only if you say yes.' },
    { code: 'EXP 05', title: 'Expiry & rotation', text: 'A use-first list and reminders, sent as local notifications on your device. There is no push service and nothing leaves the phone.' },
    { code: 'TGT 06', title: 'Targets & shopping list', text: 'Set goals like "30 days of food for four people". The app shows the gap and turns it into a shopping list.' },
    { code: 'PRT 07', title: 'Paper reports', text: 'Printable inventories, expiry lists and checklists, generated on your device. Phones run flat; paper does not.' },
    { code: 'VLT 08', title: 'Shared vaults', text: 'Share your stores with family or a group, in person only, by QR code. Choose per person which categories and storages they see, and whether they can change things.' },
    { code: 'BAK 09', title: 'Backup & recovery', text: 'Encrypted backup files and a printable recovery key. You hold both; nobody else can restore your data for you.' },
  ];

  readonly principles: Entry[] = [
    { code: 'P-1', title: 'Local first', text: 'Works fully offline, with no account on any server and no internet connection.' },
    { code: 'P-2', title: 'Encrypted at rest', text: 'Everything on your device is stored encrypted and unlocked with your passphrase.' },
    { code: 'P-3', title: 'Consent before network', text: 'No data leaves the device unless you turned on sync or approved a single lookup.' },
    { code: 'P-4', title: 'Opt out any time', text: 'Sync can be switched off at any moment. Traffic stops immediately.' },
    { code: 'P-5', title: 'Zero-knowledge server', text: 'Synced data is end-to-end encrypted. The server stores ciphertext it cannot read.' },
    { code: 'P-6', title: 'Least privilege', text: 'People you share with only get the keys for what you granted them.' },
    { code: 'P-7', title: 'No tracking', text: 'No telemetry, no analytics, no ads, no third-party trackers, including on this page.' },
  ];

  readonly modes = [
    { name: 'Local', leaves: 'Nothing. Optionally, a single barcode when you approve a catalog lookup.', note: 'Default' },
    { name: 'Prepper Server', leaves: 'Encrypted data plus the minimum metadata needed to sync it.', note: 'Opt-in' },
    { name: 'Self-Hosted', leaves: 'The same as Prepper Server, but to a server you run yourself.', note: 'Opt-in' },
  ];

  readonly serverSees = [
    'That an account exists, and its public key',
    'Vault size, number of members, timestamps of changes',
    'Opaque ids of records, categories and storages (not their names)',
    'Your IP address while connected',
    'Barcodes you look up in the shared catalog',
  ];

  readonly serverNeverSees = [
    'Your passphrase, private key or vault keys',
    'Item names, quantities, nutrition, notes, photos',
    'Names of your storages and categories',
    'Your household size or location of your stores',
  ];

  readonly risks: Risk[] = [
    { code: 'R-01', level: 'High', title: 'Forgotten passphrase = lost data', text: 'There is no reset. Without your passphrase or recovery key, nobody can decrypt your data, us included.', mitigation: 'Print the recovery key at setup and make regular encrypted backups.' },
    { code: 'R-02', level: 'High', title: 'An unlocked or infected device is not protected', text: 'Encryption protects data at rest. Malware on your phone, or someone holding it unlocked, can see what you see.', mitigation: 'Auto-lock, re-authentication for sensitive categories, a healthy device.' },
    { code: 'R-03', level: 'High', title: 'Shared data cannot be taken back', text: 'Removing someone from a vault rotates the keys and protects everything after that point. Whatever they already had on their device stays with them. Remote wipe requests are best effort.', mitigation: 'Share only with people you trust, and grant only the categories they need.' },
    { code: 'R-04', level: 'Medium', title: 'The web version trusts whoever serves it', text: 'A browser app is downloaded each time from its server. A compromised server could deliver modified code. Browsers may also clear local storage under pressure.', mitigation: 'Use the Android app or self-host for higher assurance. Keep backups.' },
    { code: 'R-05', level: 'Medium', title: 'Metadata is visible to the server', text: 'With sync on, the server learns that you use Preppr, roughly how much data you have, when you change it and from which IP.', mitigation: 'Stay local, or self-host.' },
    { code: 'R-06', level: 'Medium', title: 'Storage permissions are server-enforced', text: 'Category access is enforced by encryption. Access to individual storages is enforced by the server only.', mitigation: 'Use categories for anything that must stay hidden from someone.' },
    { code: 'R-07', level: 'Medium', title: 'Not audited yet', text: 'Preppr uses established crypto libraries, but the app itself has not had an independent security audit.', mitigation: 'Read the threat model and code before trusting it with high-stakes data.' },
    { code: 'R-08', level: 'Low', title: 'Conflicting offline edits', text: 'Offline changes merge on reconnect. Stock movements always add up, but two different edits to the same field keep the newer one.', mitigation: 'Admins can review and correct the changelog.' },
    { code: 'R-09', level: 'Low', title: 'Estimates, not advice', text: '"Food left" uses averaged daily needs. Real needs vary with age, health, work and climate. This is not medical or dietary advice.', mitigation: 'Adjust the reference values to your household.' },
    { code: 'R-10', level: 'Low', title: 'Your records are your responsibility', text: 'Weapon and permit records in Preppr do not replace any legally required register. Local laws apply.', mitigation: 'Check what your jurisdiction requires.' },
    { code: 'R-11', level: 'Low', title: 'Android and web only', text: 'There is no iOS app planned at this time.', mitigation: 'The web version works in mobile browsers.' },
  ];

  constructor() {
    const t = setInterval(() => this.now.set(new Date()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }
}
