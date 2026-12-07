# 0002 — PWA com Vite + React + TypeScript

Status: aceito (2026-12-05)

## Contexto
O app precisa rodar no PC e no celular sem manter dois códigos.

## Decisão
Uma SPA em Vite + React + TypeScript com vite-plugin-pwa, Tailwind + shadcn/ui e Recharts, hospedada na Vercel (plano Hobby).
Sem Next.js: os dados vêm do Supabase, então renderização no servidor não traz ganho.

## Consequências
- Android e PC: instalação pelo Chrome/Edge.
- iPhone: instalação manual pelo Safari (Compartilhar → Adicionar à Tela de Início); push só funciona com o app instalado.
- Offline: service worker guarda a interface; lançamentos feitos offline entram numa fila e sincronizam depois.
