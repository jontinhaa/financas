/** "2230" vira "22:30" enquanto digita. */
export function clockText(text: string): string {
  const digits = text.replace(/\D/g, '').slice(0, 4)
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits
}

export const isClock = (text: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(text)
