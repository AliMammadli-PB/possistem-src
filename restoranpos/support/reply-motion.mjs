export const minimumThinkingTime = 1150;

export const waitForThinking = () => new Promise(resolve => setTimeout(resolve, minimumThinkingTime));

export function makeReplyTimeline(text) {
  const segments = typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter().segment(text), entry => entry.segment)
    : Array.from(text);
  const moments = [];
  let elapsed = 0;
  for (const segment of segments) {
    elapsed += /\s/.test(segment) ? 14 : 28;
    moments.push(elapsed);
    if (/[.!?\n]/.test(segment)) elapsed += 120;
    else if (/[,;:]/.test(segment)) elapsed += 52;
  }
  const last = moments.at(-1) ?? 0;
  const duration = Math.min(9800, Math.max(680, last));

  return {
    segments,
    at(milliseconds) {
      if (milliseconds >= duration) return segments.length;
      if (milliseconds <= 0) return 0;
      const moment = milliseconds * last / duration;
      let low = 0, high = moments.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (moments[middle] <= moment) low = middle + 1;
        else high = middle;
      }
      return low;
    },
  };
}
