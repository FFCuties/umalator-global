// SPDX-License-Identifier: GPL-3.0-or-later
(() => {
  'use strict';

  const gradeSuffix = /^[○◎〇◯×©®&:;=+\uFFFD0oOQc@.,'“”…!?-]{0,3}$/u;
  const leadingNoise = /^["'‘’“”|]+/;
  const innateUnique = id => /^1\d{4,5}$/.test(id);

  // The default reader scales the screenshot to 1138 pixels and passes an
  // RGBA image. Look for a brown ring immediately after the last word.
  function readGrade(image, word, columnRight) {
    const width = image.cols;
    const pixels = image.data;
    const left = Math.max(0, Math.floor(word.x1 + 3));
    const right = Math.min(width, columnRight, Math.ceil(word.x1 + 46));
    const top = Math.max(0, Math.floor(word.y0 - 9));
    const bottom = Math.min(image.rows, Math.ceil(word.y1 + 9));
    const w = right - left, h = bottom - top;
    if (w < 13 || h < 13) return null;

    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const offset = ((top + y) * width + left + x) * 4;
        const r = pixels[offset], g = pixels[offset + 1], b = pixels[offset + 2];
        if (r - g >= 13 && r - b >= 20 && 0.299 * r + 0.587 * g + 0.114 * b < 180) {
          mask[y * w + x] = 1;
        }
      }
    }

    const found = new Set();
    const visited = new Uint8Array(mask.length);
    for (let start = 0; start < mask.length; start++) {
      if (!mask[start] || visited[start]) continue;
      const queue = [start];
      visited[start] = 1;
      let minX = w, maxX = 0, minY = h, maxY = 0;
      for (let point = 0; point < queue.length; point++) {
        const x = queue[point] % w, y = Math.floor(queue[point] / w);
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
        for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
            const next = ny * w + nx;
            if (mask[next] && !visited[next]) {
              visited[next] = 1;
              queue.push(next);
            }
          }
        }
      }

      const ringWidth = maxX - minX + 1, ringHeight = maxY - minY + 1;
      if (ringWidth < 13 || ringWidth > 36 || ringHeight < 13 || ringHeight > 36 ||
          ringWidth / ringHeight < 0.8 || ringWidth / ringHeight > 1.25 ||
          minX === 0 || maxX === w - 1 || minY === 0 || maxY === h - 1) continue;

      const centerY = top + (minY + maxY) / 2;
      if (Math.abs(centerY - (word.y0 + word.y1) / 2) > 9) continue;
      const outer = Array.from({length: 4}, () => ({area: 0, ink: 0}));
      const inner = Array.from({length: 4}, () => ({area: 0, ink: 0}));
      let centerInk = 0, centerArea = 0;
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const dx = (2 * (x - minX) + 1) / ringWidth - 1;
          const dy = (2 * (y - minY) + 1) / ringHeight - 1;
          const radius = Math.hypot(dx, dy);
          const quadrant = Number(dx >= 0) + 2 * Number(dy >= 0);
          const ink = mask[y * w + x];
          const band = radius >= 0.76 && radius <= 1.05 ? outer[quadrant] :
            radius >= 0.35 && radius <= 0.70 ? inner[quadrant] : null;
          if (band) {
            band.area++;
            band.ink += ink;
          }
          if (radius <= 0.30) {
            centerArea++;
            centerInk += ink;
          }
        }
      }
      if (centerInk / centerArea > 0.12 || outer.some(band => band.ink / band.area < 0.42)) continue;
      if (inner.every(band => band.ink / band.area < 0.15)) found.add('○');
      if (inner.every(band => band.ink / band.area > 0.31)) found.add('◎');
    }
    return found.size === 1 ? [...found][0] : null;
  }

  function gradeBase(text, bases) {
    for (let trim = 0; trim <= 3; trim++) {
      const end = text.length - trim;
      if (end > 0 && gradeSuffix.test(text.slice(end))) {
        const base = bases.get(text.slice(0, end).toLowerCase());
        if (base) return base;
      }
    }
    return null;
  }

  function lastNameWord(words, lastToken, normalize) {
    for (const word of [...words].reverse()) {
      const text = normalize(word.text).replace(leadingNoise, '').toLowerCase();
      if (!text.startsWith(lastToken) || !gradeSuffix.test(text.slice(lastToken.length))) continue;
      if (text === lastToken) return word.bbox;
      // Tesseract sometimes puts the mark in the same word as the last letters.
      const symbols = word.symbols?.filter(symbol => !leadingNoise.test(symbol.text));
      const last = symbols?.[lastToken.length - 1];
      if (last) return {...word.bbox, x1: last.bbox.x1};
    }
    return null;
  }

  function decodeSkills(image, columns, normalize, closest, cleanMultiline) {
    const bases = new Map();
    for (const {name} of Object.values(globalThis.UmaForkData.skills)) {
      if (!/[○◎]$/u.test(name)) continue;
      const base = name.slice(0, -1).trimEnd();
      bases.set(normalize(base).toLowerCase(), base);
    }

    let uniqueLv = 0;
    const skills = columns.flatMap((lines, column) => {
      const words = lines.flatMap(line => line.words ?? []);
      return cleanMultiline(lines).map((line, row) => {
        let text = normalize(line.text);
        const level = /Lvl(10|[1-9])$/i.exec(text) ??
          (column === 0 && row === 0 ? /L[vVyY][lIi1|\]](10|[1-9])$/i.exec(text) : null);
        if (level) {
          const name = text.slice(0, level.index);
          // A fuzzy level token may only identify the character's innate skill.
          if (closest(name).some(innateUnique)) {
            uniqueLv = Number(level[1]);
            text = name;
          }
        }

        let candidates = closest(text);
        const base = gradeBase(text.replace(leadingNoise, ''), bases);
        if (base) {
          const lastToken = normalize(base.split(/\s+/).at(-1)).toLowerCase();
          const rowWords = words.filter(word => word.bbox.y0 <= line.bbox.y1 && word.bbox.y1 >= line.bbox.y0);
          const anchor = lastNameWord(rowWords, lastToken, normalize);
          const grade = anchor && readGrade(image, anchor, column === 0 ? 570 : 1105);
          if (grade) {
            const name = `${base} ${grade}`;
            const confirmed = closest(normalize(name)).filter(id => globalThis.UmaForkData.skills[id]?.name === name);
            if (confirmed.length) candidates = confirmed;
          }
        }
        return {candidates, bbox: line.bbox};
      });
    });
    return {skills, uniqueLv};
  }

  globalThis.UmaForkOcr = Object.freeze({decodeSkills});
})();
