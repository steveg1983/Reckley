/**
 * A name as a chart's axis can draw it. Recharts wraps a name at its spaces
 * only, and draws it to the LEFT of the axis, so a longer word lost its
 * beginning off the edge of the chart. It keeps its beginning and ends in an
 * ellipsis instead; the whole name is in the tooltip and the table beneath.
 */
export function chartAxisName(name: string, longestWord: number): string {
  return name
    .split(' ')
    .map(word => {
      const letters = Array.from(word);
      return letters.length > longestWord ? `${letters.slice(0, longestWord - 1).join('')}…` : word;
    })
    .join(' ');
}
