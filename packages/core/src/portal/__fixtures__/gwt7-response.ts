// Builds a synthetic protocol-7 `//OK[…]` response from a value graph, the inverse of
// `Gwt7Codec.decodeResponse`, so a facade's test runs SII's answer through the real codec and the
// real read layouts. A node may list fewer values than its layout: the rest are a null object, a
// null string, 0, the long "A" or an empty collection. Test-only; never captured data.
import type { Gwt7Node, Gwt7Value } from '../gwt.js';

const isNode = (v: Gwt7Value | undefined): v is Gwt7Node =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function encodeOk7(root: Gwt7Value, read: Readonly<Record<string, string>>): string {
  const strings: string[] = [];
  const tokens: (number | string)[] = [];
  const str = (s: string | null): number => {
    if (s === null) return 0;
    const i = strings.indexOf(s);
    if (i >= 0) return i + 1;
    strings.push(s);
    return strings.length;
  };
  const object = (v: Gwt7Value | undefined): void => {
    if (v === null || v === undefined) {
      tokens.push(0);
      return;
    }
    if (!isNode(v)) throw new Error('se esperaba un nodo');
    tokens.push(str(`${v.cls}/1`));
    if (v.cls.startsWith('[')) {
      tokens.push(v.values.length);
      v.values.forEach((x) => object(x));
      return;
    }
    const ops = read[v.cls];
    if (ops === undefined) throw new Error(`sin layout: ${v.cls}`);
    [...ops].forEach((op, k) => {
      const x = v.values[k];
      if (op === 'o') object(x);
      else if (op === 's') tokens.push(str(typeof x === 'string' ? x : null));
      else if (op === 'l') tokens.push(typeof x === 'string' ? x : 'A');
      else if (op === 'L' || op === 'M') {
        const list = Array.isArray(x) ? x : [];
        tokens.push(list.length);
        for (const item of list) {
          if (op === 'M' && Array.isArray(item)) item.forEach((e) => object(e));
          else object(item);
        }
      } else tokens.push(typeof x === 'number' ? x : 0);
    });
  };
  object(root);
  const payload = tokens.reverse().map((t) => JSON.stringify(t));
  return `//OK[${[...payload, JSON.stringify(strings), '0', '7'].join(',')}]`;
}
