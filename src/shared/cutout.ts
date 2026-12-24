// The two decisions of the cutout job that need no picture.

/** the list the style packs write: one picture per line, `source<Tab>output` */
export const cutList = (text: string): [string, string][] =>
  text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => {
      const [src, dst, more] = l.split('\t')
      if (!src || !dst || more !== undefined) throw new Error(`清单这一行写法不对（要写 原图<Tab>输出）：${l}`)
      return [src, dst]
    })

/**
 * Would these cutouts look worse than none? `share` is how much of the person the model could
 * not make up its mind about, `sure` how sure it was of the rest; null where nobody was found.
 * Clean indoor footage stays under 0.2 and over 0.94; the ones that came out torn were over
 * 0.38 or under 0.9.
 */
export function unsure(found: ({ share: number; sure: number } | null)[]) {
  const there = found.filter((f) => f !== null)
  return there.filter((f) => f.share > 0.35 || f.sure < 0.9).length > there.length / 4
}
