'use strict';
importScripts('../app/vendor/opencv.js', '../app/recognition-vision.js');

function extract(pixels, entry, exit, ratio, map, scale) {
  const window = windowFeatures(pixels, entry.map(value => value * ratio), START_ROOM_WINDOW_1080 * ratio);
  if (!window) throw Error(`No start-room window for ${map.id}`);
  const {points, descriptors} = window;
  try {
    const result = {points: [], descriptors: []};
    for (const [i, point] of points.entries()) {
      const x = point[0] / ratio, y = point[1] / ratio;
      const distance = Math.hypot(x - entry[0], y - entry[1]);
      if (distance < 50 || distance > 125 || Math.hypot(x - exit[0], y - exit[1]) < 50) continue;
      result.points.push([x, y].map((value, axis) =>
        (map.portalGeometry.entrance[axis] + (value - entry[axis]) / scale) / 2));
      result.descriptors.push(...descriptors.data.subarray(i * 32, (i + 1) * 32));
      if (result.points.length === 128) break;
    }
    if (result.points.length < 8) throw Error(`Too few start-room features for ${map.id}`);
    return result;
  } finally { descriptors.delete(); }
}

self.onmessage = async ({data}) => {
  try {
    await initialized;
    detector = new cv.ORB(1800, 1.2, 8, 15, 0, 2, cv.ORB_HARRIS_SCORE, 31, 12);
    const samples = [];
    for (const {id, image, map, pixelsPerMapPixel1080: scale} of data.samples) {
      const bitmap = await decode(image);
      try {
        const size = [bitmap.width, bitmap.height];
        // Match fog_view.camera: a map narrower than the view is centered,
        // while a taller map follows the front door within the map's edges.
        const offset = size.map((view, axis) => {
          const span = map.size[axis] * scale;
          return span <= view ? (view - span) / 2 :
            Math.min(0, Math.max(view - span, view / 2 - map.portalGeometry.entrance[axis] * scale));
        });
        const entrance = map.portalGeometry.entrance.map((value, axis) => offset[axis] + value * scale);
        const exit = map.portalGeometry.exit.map((value, axis) => offset[axis] + value * scale);
        const {pixels, ratio} = crop(bitmap, [0, 0, 1, 1]);
        samples.push({id, size, entrance, exit, ...extract(pixels, entrance, exit, ratio, map, scale)});
      } finally { bitmap.close(); }
    }
    postMessage({samples});
  } catch (error) { postMessage({error: String(error?.message || error)}); }
  finally { detector?.delete(); }
};
