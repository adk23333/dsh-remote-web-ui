import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * 守 bundle patch 的结构与求值契约：
 * 1. connection 行的 !!js 标量能在三种 webStartup 场景下正确求值并保留命令行 --trusted-host；
 * 2. insert 行 id 不重复且不与官方行撞名。
 */
const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')

function entries(source) {
  return source.split(/^- /m).slice(1).map((block) => `- ${block}`)
}

const blocks = entries(patch)

test('connection 行声明 remote-authority，且不吞掉命令行 --trusted-host', () => {
  const connection = blocks.find((block) => /^- id: connection\s*$/m.test(block))
  assert.ok(connection, '缺少 `- id: connection` 覆盖')
  // 必须带引号写成标量字符串：裸写以 `[` 开头会被 YAML 解析成 flow sequence。
  const match = connection.match(/^\s+trustedHosts:\s+!!js\s+"([^"\r\n]+)"\s*$/m)
  assert.ok(match, 'trustedHosts 必须是带引号的 !!js 表达式标量')

  const expr = match[1]
  assert.doesNotMatch(expr, /127\.0\.0\.1|localhost/, '标记必须是 remote authority：回环条目不翻转判定')

  // 在三种启动场景下真实求值：无 webStartup、空数组、已有 --trusted-host。
  const evaluate = new Function('ctx', `return (${expr})`)
  const withoutStartup = evaluate({ get: () => undefined })
  const emptyStartup = evaluate({ get: (key) => (key === 'webStartup' ? { trustedHosts: [] } : undefined) })
  const withFlags = evaluate({
    get: (key) => (key === 'webStartup' ? { trustedHosts: ['app.example', '10.0.0.5:3080'] } : undefined),
  })

  assert.equal(Array.isArray(withoutStartup) && withoutStartup.length === 1, true, '无 webStartup 时应产出唯一标记项')
  assert.deepEqual(emptyStartup, withoutStartup, '空 trustedHosts 时应产出相同标记项')
  assert.deepEqual(
    withFlags,
    ['app.example', '10.0.0.5:3080', ...withoutStartup],
    '必须保留命令行 --trusted-host 的既有条目',
  )

  // 核对标记项符合宿主 assertTrustedAuthority（规范裸 host[:port]）且为不可解析的 .invalid 远端域名。
  const marker = withoutStartup[0]
  assert.equal(typeof marker, 'string')
  assert.match(marker, /\.invalid$/, '标记应落入 RFC 2606 .invalid 保留域')
  const parsed = new URL(`http://${marker}`)
  const canonical = parsed.port === '' ? parsed.hostname : `${parsed.hostname}:${parsed.port}`
  assert.equal(canonical, marker.toLowerCase(), '标记必须是规范裸 authority')
  assert.notEqual(parsed.hostname, 'localhost')
  assert.notEqual(parsed.hostname, '[::1]')
  assert.equal(parsed.hostname.startsWith('127.'), false)
})

test('insert 行 id 不重复且不与官方行 id 相撞', () => {
  const ids = [...patch.matchAll(/^ {4}- id: (\S+)\s*$/gm)].map((match) => match[1])
  assert.ok(ids.includes('remote-web-ui'), '缺少插件自己的 loader 行')
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index)
  assert.deepEqual(duplicates, [], '同一个 patch 里出现重复 id')
  for (const reserved of ['remote-access', 'directory-picker', 'connection']) {
    assert.equal(ids.includes(reserved), false, `insert 行 id 不能叫 ${reserved}`)
  }
})
