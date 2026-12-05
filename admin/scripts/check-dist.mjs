import { readdirSync, readFileSync } from 'node:fs'

const assets = new URL('../dist/assets/', import.meta.url)
const forbidden = ['admin123', 'demo-admin-token', 'admin@demo.local']
const files = readdirSync(assets).filter((name) => name.endsWith('.js'))

for (const name of files) {
  const content = readFileSync(new URL(name, assets), 'utf8')
  for (const needle of forbidden) {
    if (content.includes(needle)) {
      console.error(`生产包仍包含 demo 口令「${needle}」：dist/assets/${name}`)
      process.exit(1)
    }
  }
}

console.log(`生产包 demo 扫描通过（${files.length} 个 JS 文件）`)
