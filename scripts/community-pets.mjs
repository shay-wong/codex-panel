const petdex = 'https://assets.petdex.dev';
const gallery = 'https://codex-pets.net';
const pageSize = 12;
const validId = /^[a-z0-9][a-z0-9_-]{0,127}$/i;

function assetUrl(value, origin, prefix) {
  if (typeof value !== 'string' || !value) return undefined;
  const url = URL.parse(value, origin);
  if (url?.origin !== origin || url.username || url.password || !url.pathname.startsWith(prefix)) return undefined;
  return url.href;
}

function imageUrl(value, origin, prefix) {
  const url = assetUrl(value, origin, prefix);
  return url && /\.(png|webp)$/i.test(new URL(url).pathname) ? url : undefined;
}

async function download(url, limit) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!response.ok || !response.body) throw new Error(`社区资源下载失败（HTTP ${response.status}）`);
  const chunks = [];
  let size = 0;
  // 限制实际解压后的字节数，避免依赖服务端声明的 Content-Length。
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw new Error('社区资源超过大小限制');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function readJson(url, limit = 4 * 1024 * 1024) {
  return JSON.parse((await download(url, limit)).toString('utf8'));
}

function preview(spritesheetUrl, version) {
  return { spritesheetUrl, columns: 8, rows: version === 2 ? 11 : 9, frame: 0, aspectRatio: 192 / 208 };
}

function validName(name) {
  return typeof name === 'string' && name.length <= 240 && name.trim() && !/[\x00-\x1f\x7f]/.test(name);
}

async function petdexDirectory() {
  const data = await readJson(`${petdex}/manifests/petdex-v2.json`);
  if (data?.v !== 2 || !Array.isArray(data.fields) || !Array.isArray(data.pets)) throw new Error('Petdex 目录格式无效');
  const [slug, displayName, sheet, manifest, version] = ['slug', 'displayName', 'spritesheet', 'petJson', 'spriteVersionNumber']
    .map(field => data.fields.indexOf(field));
  if ([slug, displayName, sheet, manifest, version].includes(-1)) throw new Error('Petdex 目录缺少资源字段');
  return data.pets.flatMap(row => {
    if (!Array.isArray(row)) return [];
    const id = row[slug], name = row[displayName];
    const spritesheetUrl = imageUrl(row[sheet], petdex, '/pets/');
    const manifestUrl = assetUrl(row[manifest], petdex, '/pets/');
    if (typeof id !== 'string' || !validId.test(id) || !validName(name) || !spritesheetUrl || !manifestUrl) return [];
    return [{ id, name, preview: preview(spritesheetUrl, row[version]), spritesheetUrl, manifestUrl }];
  });
}

function galleryPet(entry) {
  const id = entry?.id, name = entry?.displayName;
  const spritesheetUrl = imageUrl(entry?.spritesheetUrl, gallery, '/assets/pets/');
  if (typeof id !== 'string' || !validId.test(id) || !validName(name) || !spritesheetUrl) return null;
  const thumbnailUrl = imageUrl(entry.posterUrl, gallery, '/assets/pets/');
  return {
    id, name,
    description: typeof entry.description === 'string' ? entry.description.slice(0, 500) : undefined,
    thumbnailUrl,
    preview: thumbnailUrl ? undefined : preview(spritesheetUrl, entry.spriteVersionNumber),
    spritesheetUrl, manifestUrl: new URL('pet.json', spritesheetUrl).href,
  };
}

export async function listCommunityPets(source, query, page) {
  if (typeof query !== 'string' || query.length > 120 || !Number.isSafeInteger(page) || page < 1 || page > 10_000) {
    throw new Error('社区目录查询参数无效');
  }
  let pets, total, totalPages;
  if (source === 'petdex') {
    const keyword = query.trim().toLowerCase();
    const matches = (await petdexDirectory()).filter(pet => `${pet.name} ${pet.id}`.toLowerCase().includes(keyword));
    pets = matches.slice((page - 1) * pageSize, page * pageSize);
    total = matches.length;
    totalPages = Math.ceil(total / pageSize);
  } else if (source === 'gallery') {
    const params = new URLSearchParams({ q: query.trim(), page: String(page), pageSize: String(pageSize) });
    const result = await readJson(`${gallery}/api/pets?${params}`);
    if (!Array.isArray(result?.pets) || !Number.isInteger(result.total) || !Number.isInteger(result.totalPages)) {
      throw new Error('Codex Pets Gallery 目录格式无效');
    }
    pets = result.pets.map(galleryPet).filter(Boolean);
    ({ total, totalPages } = result);
  } else {
    throw new Error('不支持的宠物平台');
  }
  return { pets: pets.map(({ id, name, description, thumbnailUrl, preview }) => ({ id, name, description, thumbnailUrl, preview })), total, totalPages };
}

export async function downloadCommunityPet(source, id, imageLimit) {
  if (typeof id !== 'string' || !validId.test(id)) throw new Error('社区宠物 ID 无效');
  let pet;
  if (source === 'petdex') {
    pet = (await petdexDirectory()).find(item => item.id === id);
  } else if (source === 'gallery') {
    const result = await readJson(`${gallery}/api/pets/${encodeURIComponent(id)}`);
    pet = galleryPet(result?.pet);
  } else {
    throw new Error('不支持的宠物平台');
  }
  if (!pet || pet.id !== id) throw new Error('找不到该社区宠物');
  const [metadata, image] = await Promise.all([
    readJson(pet.manifestUrl, 1024 * 1024),
    download(pet.spritesheetUrl, imageLimit),
  ]);
  if (!validName(metadata?.displayName)
    || typeof metadata.spritesheetPath !== 'string'
    || !/^[^\\/:\x00-\x1f\x7f]+\.(?:png|webp)$/i.test(metadata.spritesheetPath)
    || ![undefined, 1, 2].includes(metadata.spriteVersionNumber)) {
    throw new Error('社区宠物清单无效');
  }
  return { metadata, image, extension: new URL(pet.spritesheetUrl).pathname.split('.').pop()?.toLowerCase() };
}
