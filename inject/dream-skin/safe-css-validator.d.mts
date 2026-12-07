export function decodeAndValidateSafeCss(bytes: Uint8Array): {
  source: string;
  runtimeSource: string;
};

export function compileSafeCss(source: string): string;
