const SMALL = new Set(['da', 'das', 'de', 'do', 'dos', 'e'])

/** Nome de regra, que o banco guarda em minúsculas: "cine marajo" vira "Cine Marajo". */
export const ruleName = (pattern: string): string => niceName(pattern.toLocaleUpperCase('pt-BR'))

/** "PADARIA DO PORTO" vira "Padaria do Porto". Nome que já tem minúscula fica como veio. */
export function niceName(name: string): string {
  if (/\p{Ll}/u.test(name)) return name
  return name
    .toLocaleLowerCase('pt-BR')
    .split(' ')
    .map((word, i) =>
      i > 0 && SMALL.has(word) ? word : word.charAt(0).toLocaleUpperCase('pt-BR') + word.slice(1),
    )
    .join(' ')
}
