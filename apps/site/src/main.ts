import { provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { Site } from './app/site';

bootstrapApplication(Site, { providers: [provideZonelessChangeDetection()] }).catch((err) => console.error(err));
