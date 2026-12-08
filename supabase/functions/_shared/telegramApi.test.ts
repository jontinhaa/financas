import { assertEquals } from './testing.ts'
import { isAllowedApiBase } from './telegramApi.ts'

Deno.test('TELEGRAM_API_BASE aceita a API oficial e um dublê local', () => {
  assertEquals(isAllowedApiBase('https://api.telegram.org'), true)
  assertEquals(isAllowedApiBase('http://127.0.0.1:9'), true)
  assertEquals(isAllowedApiBase('http://localhost:54399'), true)
  assertEquals(isAllowedApiBase('http://[::1]:8080'), true)
})

Deno.test('TELEGRAM_API_BASE recusa qualquer outro endereço, para o token não sair', () => {
  assertEquals(isAllowedApiBase('https://api.telegram.org.evil.com'), false)
  assertEquals(isAllowedApiBase('http://api.telegram.org'), false)
  assertEquals(isAllowedApiBase('https://exemplo.com'), false)
  assertEquals(isAllowedApiBase('http://127.0.0.1.nip.io'), false)
  assertEquals(isAllowedApiBase('http://user:pw@127.0.0.1:9'), false)
  assertEquals(isAllowedApiBase('http://127.0.0.1:9/outro'), false)
  assertEquals(isAllowedApiBase('ftp://127.0.0.1'), false)
  assertEquals(isAllowedApiBase('nada'), false)
})
