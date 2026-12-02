// Same theme as the app; only the scanned sources differ.
import base from '../web/tailwind.config.js';

export default { ...base, content: ['./src/**/*.{html,ts}'] };
