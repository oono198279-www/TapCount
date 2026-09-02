export const SIZE_LEVELS = [0.0065, 0.009, 0.012, 0.0155, 0.019, 0.023, 0.028];

export function fitTransform(viewWidth, viewHeight, imageWidth, imageHeight, zoom = 1, panX = 0, panY = 0) {
  const fitScale = Math.min(viewWidth / imageWidth, viewHeight / imageHeight);
  const scale = fitScale * zoom;
  return {
    scale,
    x: (viewWidth - imageWidth * scale) / 2 + panX,
    y: (viewHeight - imageHeight * scale) / 2 + panY,
  };
}

export function screenToImage(point, transform) {
  return { x: (point.x - transform.x) / transform.scale, y: (point.y - transform.y) / transform.scale };
}

export function imageToScreen(point, transform) {
  return { x: transform.x + point.x * transform.scale, y: transform.y + point.y * transform.scale };
}

export function isInsideImage(point, width, height) {
  return point.x >= 0 && point.y >= 0 && point.x <= width && point.y <= height;
}

export function stampRadius(sizeLevel, imageWidth, imageHeight) {
  return Math.min(imageWidth, imageHeight) * SIZE_LEVELS[sizeLevel];
}

export function findNearbyStamp(stamps, point, radius) {
  let nearest = null;
  let nearestDistance = Infinity;
  for (const stamp of stamps) {
    const distance = Math.hypot(stamp.x - point.x, stamp.y - point.y);
    const threshold = Math.max(radius, stamp.radius) * 1.25;
    if (distance < threshold && distance < nearestDistance) {
      nearest = stamp;
      nearestDistance = distance;
    }
  }
  return nearest;
}

export function isClearTap(start, end, durationMs, maxDistance = 9, maxDuration = 650) {
  return Math.hypot(end.x - start.x, end.y - start.y) <= maxDistance && durationMs <= maxDuration;
}

export function nextStampNumber(stamps) {
  return stamps.length ? Math.max(...stamps.map((stamp) => stamp.number || 0)) + 1 : 1;
}
