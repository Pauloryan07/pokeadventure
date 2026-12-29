const fs = require('node:fs');
const path = require('node:path');

const directory = path.join(__dirname, '../public/assets/gracidea/hoenn');
const source = JSON.parse(fs.readFileSync(path.join(directory, 'hoenn-route-119.json'), 'utf8'));
const width = source.width;
const height = 60;
const map = {
  ...source, height,
  layers: source.layers.filter((layer) => layer.type === 'tilelayer').map((layer) => ({
    ...layer, width, height, data: layer.data.slice(0, width * height),
  })),
};

// Add small grass patches beside the trail where the scenery is clear.
const details = map.layers.find((layer) => layer.name === '2');
const collision = map.layers.find((layer) => layer.name === 'collision');
for (const [left, top] of [[10, 8], [27, 18], [9, 30], [27, 42], [11, 51]]) {
  for (let y = top; y < top + 3; y++) {
    for (let x = left; x < left + 3; x++) {
      const index = y * width + x;
      const occupied = map.layers.some((layer) =>
        /^[234]/.test(layer.name) && layer.data[index] !== 0);
      if (!occupied && collision.data[index] === 0) details.data[index] = 95;
    }
  }
}

// Open an east–west footpath through the forest.
for (let x = 0; x < width; x++) {
  for (let y = 29; y <= 31; y++) {
    const index = y * width + x;
    for (const layer of map.layers) {
      if (layer.name === 'collision') layer.data[index] = 0;
      else if (/^1/.test(layer.name)) layer.data[index] = 114;
      else layer.data[index] = 0;
    }
  }
}

// A river runs north–south. The bridge deck is drawn by the scene.
for (let y = 0; y < height; y++) {
  for (let x = 12; x <= 18; x++) {
    const index = y * width + x;
    for (const layer of map.layers) {
      if (layer.name === 'collision') layer.data[index] = y === 30 ? 0 : 2;
      else if (/^1/.test(layer.name)) layer.data[index] = 4978;
      else layer.data[index] = 0;
    }
  }
}
// Rails keep the player on the center of the bridge.
for (let x = 11; x <= 19; x++) {
  collision.data[29 * width + x] = 1;
  collision.data[31 * width + x] = 1;
}

// Replace the sandy strip beside the cliff with water. Keep the two
// approaches to the staircase on dry ground.
const sandyTiles = new Set([2488, 2489, 2490, 2491, 2492, 2493,
  2601, 2602, 2603, 2604, 2605, 2606, 2714, 2715, 2716, 2717, 2718, 2719]);
const ground = map.layers.find((layer) => layer.name === '1');
for (let y = 8; y <= 28; y++) {
  for (let x = 24; x <= 34; x++) {
    const index = y * width + x;
    if (x >= 27 && x <= 28 && y >= 25) continue;
    if (!sandyTiles.has(details.data[index])) continue;
    ground.data[index] = 4978;
    details.data[index] = 0;
    collision.data[index] = 2;
  }
}
// The staircase crosses the cliff in two columns and two rows.
for (let y = 26; y <= 27; y++) {
  for (let x = 27; x <= 28; x++) {
    collision.data[y * width + x] = 0;
  }
}
fs.writeFileSync(path.join(directory, 'forest-trail.json'), JSON.stringify(map));
