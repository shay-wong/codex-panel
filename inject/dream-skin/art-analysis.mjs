const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function rgbToHsl({ r, g, b }) {
  const values = [r, g, b].map((value) => value / 255);
  const max = Math.max(...values);
  const min = Math.min(...values);
  const lightness = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: lightness };
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue;
  if (max === values[0]) hue = (values[1] - values[2]) / delta + (values[1] < values[2] ? 6 : 0);
  else if (max === values[1]) hue = (values[2] - values[0]) / delta + 2;
  else hue = (values[0] - values[1]) / delta + 4;
  return { h: hue * 60, s: saturation, l: lightness };
}

export function analyzeArtImage(image) {
  const ratio = image.naturalWidth / image.naturalHeight;
  if (!Number.isFinite(ratio) || ratio <= 0) return null;
  const maxDimension = 96;
  const width = Math.max(16, Math.round(ratio >= 1 ? maxDimension : maxDimension * ratio));
  const height = Math.max(16, Math.round(ratio >= 1 ? maxDimension / ratio : maxDimension));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext?.("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, width, height);
  const data = context.getImageData(0, 0, width, height).data;
  const samples = new Array(width * height);
  const bins = Array.from({ length: 24 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }));
  let lightTotal = 0;
  let count = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if (data[offset + 3] < 32) continue;
      const rgb = { r: data[offset], g: data[offset + 1], b: data[offset + 2] };
      const light = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
      const hsl = rgbToHsl(rgb);
      samples[y * width + x] = { light, saturation: hsl.s };
      lightTotal += light;
      count += 1;
      if (hsl.s >= 0.16 && hsl.l >= 0.16 && hsl.l <= 0.86) {
        const bin = bins[Math.min(23, Math.floor(hsl.h / 15))];
        const weight = hsl.s * (1 - Math.abs(hsl.l - 0.52) * 0.85);
        bin.weight += weight;
        bin.r += rgb.r * weight;
        bin.g += rgb.g * weight;
        bin.b += rgb.b * weight;
      }
    }
  }
  if (!count) return null;
  const brightness = lightTotal / count;
  const information = (start, end) => {
    let total = 0;
    let totalSquared = 0;
    let edges = 0;
    let edgeCount = 0;
    let pixels = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = start; x < end; x += 1) {
        const sample = samples[y * width + x];
        if (!sample) continue;
        total += sample.light;
        totalSquared += sample.light * sample.light;
        pixels += 1;
        const previous = x > start ? samples[y * width + x - 1] : null;
        const above = y > 0 ? samples[(y - 1) * width + x] : null;
        if (previous) { edges += Math.abs(sample.light - previous.light); edgeCount += 1; }
        if (above) { edges += Math.abs(sample.light - above.light); edgeCount += 1; }
      }
    }
    const mean = pixels ? total / pixels : 0;
    const variance = pixels ? Math.max(0, totalSquared / pixels - mean * mean) : 1;
    return Math.sqrt(variance) * 0.58 + (edgeCount ? edges / edgeCount : 1) * 0.42;
  };
  const zoneWidth = Math.max(1, Math.floor(width * 0.38));
  const leftInformation = information(0, zoneWidth);
  const rightInformation = information(width - zoneWidth, width);
  let safeArea = "center";
  if (leftInformation < rightInformation * 0.86) safeArea = "left";
  else if (rightInformation < leftInformation * 0.86) safeArea = "right";

  let saliencyTotal = 0;
  let saliencyX = 0;
  let saliencyY = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sample = samples[y * width + x];
      if (!sample) continue;
      const previous = x > 0 ? samples[y * width + x - 1] : null;
      const above = y > 0 ? samples[(y - 1) * width + x] : null;
      const edge = (previous ? Math.abs(sample.light - previous.light) : 0) +
        (above ? Math.abs(sample.light - above.light) : 0);
      const weight = 0.01 + Math.abs(sample.light - brightness) * 0.48 +
        sample.saturation * 0.34 + edge * 0.28;
      saliencyTotal += weight;
      saliencyX += (x + 0.5) / width * weight;
      saliencyY += (y + 0.5) / height * weight;
    }
  }
  let focusX = saliencyTotal ? saliencyX / saliencyTotal : 0.5;
  let focusY = saliencyTotal ? saliencyY / saliencyTotal : 0.5;
  if (safeArea === "left") focusX = Math.max(0.64, focusX);
  if (safeArea === "right") focusX = Math.min(0.36, focusX);
  focusX = clamp(focusX, 0.12, 0.88);
  focusY = clamp(focusY, 0.18, 0.82);

  const accentBin = bins.reduce((best, candidate) => candidate.weight > best.weight ? candidate : best, bins[0]);
  const accentRgb = accentBin.weight > 0 ? {
    r: clamp(accentBin.r / accentBin.weight, 0, 255),
    g: clamp(accentBin.g / accentBin.weight, 0, 255),
    b: clamp(accentBin.b / accentBin.weight, 0, 255),
  } : null;
  const aspect = ratio >= 2.25 ? "ultrawide" : ratio >= 1.45 ? "wide"
    : ratio >= 1.08 ? "landscape" : ratio >= 0.9 ? "square" : "portrait";
  return {
    width: image.naturalWidth,
    height: image.naturalHeight,
    ratio,
    wide: ratio >= 1.75,
    aspect,
    brightness,
    shell: brightness >= 0.58 ? "light" : "dark",
    safeArea,
    focusX,
    focusY,
    taskMode: ratio >= 2.25 ? "banner" : "ambient",
    accentRgb,
  };
}
