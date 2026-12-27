import { WATCH_LOOKS } from './looks.ts'

it('cada vigia tem um assunto só dele: dois são do mesmo personagem', () => {
  const titles = Object.values(WATCH_LOOKS).map((look) => look.title)
  expect(new Set(titles).size).toBe(titles.length)
})
