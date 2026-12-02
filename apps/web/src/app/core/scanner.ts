// Browser barcode scanning via the camera and the built-in BarcodeDetector API (Chromium, Android).
// No library and no network: frames never leave the device. Native (Capacitor/ML Kit) comes later.

interface DetectedBarcode {
  rawValue: string;
  format: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
interface BarcodeDetectorCtor {
  new (opts?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats(): Promise<string[]>;
}

const WANTED = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];
const INTERVAL_MS = 200;

const ctor = () => (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;

export const scannerSupported = () => !!ctor() && !!navigator.mediaDevices?.getUserMedia;

export type ScanError = 'unsupported' | 'denied' | 'no_camera' | 'camera_error';

export class BrowserScanner {
  private stream: MediaStream | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private detector: BarcodeDetectorLike | null = null;
  private paused = false;

  /** Asks for camera permission (browser prompt) and starts detecting into `onCode`. */
  async start(video: HTMLVideoElement, onCode: (code: string, format: string) => void): Promise<void> {
    const Detector = ctor();
    if (!Detector || !navigator.mediaDevices?.getUserMedia) throw new Error('unsupported' satisfies ScanError);
    const supported = await Detector.getSupportedFormats().catch(() => WANTED);
    this.detector = new Detector({ formats: WANTED.filter((f) => supported.includes(f)) });

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
    } catch (e) {
      const name = (e as DOMException).name;
      throw new Error((name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'no_camera' : 'camera_error') satisfies ScanError);
    }
    video.srcObject = this.stream;
    video.setAttribute('playsinline', 'true');
    await video.play();
    this.paused = false;

    const tick = async () => {
      if (!this.stream) return;
      if (!this.paused && video.readyState >= 2) {
        const found = await this.detector!.detect(video).catch(() => []);
        const hit = found.find((b) => b.rawValue);
        if (hit && !this.paused) {
          this.paused = true; // one result at a time; resume() continues
          onCode(hit.rawValue.trim(), hit.format);
        }
      }
      this.timer = setTimeout(tick, INTERVAL_MS);
    };
    void tick();
  }

  resume() {
    this.paused = false;
  }

  /** Stops the camera completely (the browser's camera indicator goes off). */
  stop() {
    clearTimeout(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
