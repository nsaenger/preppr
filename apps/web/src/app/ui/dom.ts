// Tiny event helpers so forms can bind straight to signals without @angular/forms.
export const val = (e: Event) => (e.target as HTMLInputElement | HTMLSelectElement).value;
export const checked = (e: Event) => (e.target as HTMLInputElement).checked;
