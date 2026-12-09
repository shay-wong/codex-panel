export function analyzeArtImage(image: HTMLImageElement): {
  width: number;
  height: number;
  ratio: number;
  wide: boolean;
  aspect: string;
  brightness: number;
  shell: string;
  safeArea: string;
  focusX: number;
  focusY: number;
  taskMode: string;
  accentRgb: { r: number; g: number; b: number } | null;
} | null;
