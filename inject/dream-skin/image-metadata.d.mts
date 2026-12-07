export function readImageMetadata(value: Uint8Array, extension?: string): {
  width: number;
  height: number;
  ratio: number;
  wide: boolean;
  aspect: string;
  taskMode: string;
} | null;
