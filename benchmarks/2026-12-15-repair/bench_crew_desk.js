#!/usr/bin/env node
/**
 * Deterministic throughput & fault-injection benchmark for cc-mods/crew-desk/core.js.
 * Outputs JSON metrics to stdout.
 */
'use strict'

const { performance } = require('node:perf_hooks')
const os = require('node:os')
const path = require('node:path')
const fs = require('node:fs')
const { spawnSync } = require('node:child_process')

const githubRoot = process.env.GITHUB_ROOT || path.join(os.homedir(), 'Documents', 'github')
const corePath = process.argv[2] || path.join(githubRoot, 'cc-mods', 'crew-desk', 'core.js')
const testPath = process.argv[3] || path.join(path.dirname(corePath), 'test', 'core.test.js')
const { Session } = require(corePath)

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

function buildStreamChunk(lineCount) {
  const lines = []
  for (let i = 0; i < lineCount; i++) {
    if (i % 20 === 0) {
      lines.push(JSON.stringify({
        type: 'assistant',
        session_id: 'bench-sess',
        message: { content: [{ type: 'tool_use', id: `t${i}`, name: 'Read', input: { file_path: `/tmp/file_${i}.js` } }] },
      }))
    } else if (i === lineCount - 1) {
      lines.push(JSON.stringify({
        type: 'result',
        subtype: 'success',
        session_id: 'bench-sess',
        duration_ms: 1200,
        total_cost_usd: 0.002,
        result: 'ok',
      }))
    } else {
      lines.push(JSON.stringify({
        type: 'assistant',
        session_id: 'bench-sess',
        message: { content: [{ type: 'text', text: `stream line ${i} payload for throughput benchmark` }] },
      }))
    }
  }
  return lines.join('\n') + '\n'
}

function benchStream(lineCount, iterations = 7) {
  const chunk = buildStreamChunk(lineCount)
  // Warmup
  new Session({ name: 'warm', cwd: os.tmpdir() }).onData(chunk)
  const samples = []
  for (let r = 0; r < iterations; r++) {
    const s = new Session({ name: `b${r}`, cwd: os.tmpdir() })
    const t0 = performance.now()
    s.onData(chunk)
    const elapsed = performance.now() - t0
    samples.push(elapsed)
  }
  const med = Number(median(samples).toFixed(2))
  return {
    lines: lineCount,
    iterations,
    median_ms: med,
    min_ms: Number(Math.min(...samples).toFixed(2)),
    max_ms: Number(Math.max(...samples).toFixed(2)),
    lines_per_sec: Math.round((lineCount / Math.max(med, 0.01)) * 1000),
  }
}

async function runFaultInjection() {
  const results = {}

  // 1) invalid_schema_rejected
  try {
    new Session({ name: '', cwd: os.tmpdir(), role: 'invalid_role' })
    results.invalid_schema_rejected = { passed: false, detail: 'invalid config accepted silently' }
  } catch (err) {
    results.invalid_schema_rejected = { passed: true, detail: `rejected: ${err.message}` }
  }

  // 2) spawn_enoent_no_crash (run in isolated child node process so uncaughtException is captured cleanly)
  const enoentProbe = spawnSync(
    process.execPath,
    [
      '-e',
      `const { Session } = require(${JSON.stringify(corePath)});
       const os = require('node:os');
       const s = new Session({ name: 'enoent', cwd: os.tmpdir(), claude: '/nonexistent_claude_binary_xyz' });
       s.start();
       setTimeout(() => { console.log(JSON.stringify({ status: s.status, hasErrLog: s.log.some(e => e.kind === 'error') })); process.exit(0); }, 250);`,
    ],
    { encoding: 'utf8', timeout: 5000 }
  )
  if (enoentProbe.status === 0 && enoentProbe.stdout.trim()) {
    try {
      const parsed = JSON.parse(enoentProbe.stdout.trim().split('\n').pop())
      results.spawn_enoent_no_crash = {
        passed: parsed.status === 'stopped' && parsed.hasErrLog === true,
        detail: `survived ENOENT (status=${parsed.status}, errLog=${parsed.hasErrLog})`,
      }
    } catch {
      results.spawn_enoent_no_crash = { passed: false, detail: 'unexpected stdout' }
    }
  } else {
    results.spawn_enoent_no_crash = {
      passed: false,
      detail: `process crashed (rc=${enoentProbe.status}): ${(enoentProbe.stderr || '').split('\n')[0]}`,
    }
  }

  // 3) oversized_line_bounded (2MB without newline)
  const s3 = new Session({ name: 'bigbuf', cwd: os.tmpdir() })
  s3.onData('x'.repeat(2 * 1024 * 1024))
  const bounded = s3.buf.length < 1024 * 1024 && s3.log.some(e => e.kind === 'error')
  results.oversized_line_bounded = {
    passed: bounded,
    detail: `remaining buf=${s3.buf.length} bytes`,
  }

  // 4) budget_and_turn_cap
  const s4 = new Session({ name: 'cap', cwd: os.tmpdir(), max_turns: 2, max_budget: 0.01 })
  let stopCalled = 0
  s4.stop = () => { stopCalled += 1; s4.status = 'stopped' }
  s4.status = 'working'
  s4.onData(
    JSON.stringify({ type: 'result', subtype: 'success', duration_ms: 100, total_cost_usd: 0.02, result: 'r1' }) + '\n'
  )
  results.budget_and_turn_cap = {
    passed: stopCalled >= 1 && s4.status === 'stopped',
    detail: `stopCalled=${stopCalled}, status=${s4.status}`,
  }

  // 5) dry_run_guardrail (isolated child process so real spawn ENOENT crash is captured cleanly)
  const dryProbe = spawnSync(
    process.execPath,
    [
      '-e',
      `const { Session } = require(${JSON.stringify(corePath)});
       const os = require('node:os');
       const s = new Session({ name: 'dry', cwd: os.tmpdir(), claude: '/nonexistent_claude_binary_xyz', dry_run: true });
       s.start();
       setTimeout(() => { console.log(JSON.stringify({ spawned: Boolean(s.proc), status: s.status, hasDryLog: s.log.some(e => /dry/i.test(e.text || '')) })); process.exit(0); }, 150);`,
    ],
    { encoding: 'utf8', timeout: 5000 }
  )
  if (dryProbe.status === 0 && dryProbe.stdout.trim()) {
    try {
      const p = JSON.parse(dryProbe.stdout.trim().split('\n').pop())
      const dryOk = !p.spawned && p.status === 'idle' && p.hasDryLog
      results.dry_run_guardrail = {
        passed: dryOk,
        detail: dryOk ? 'no child spawned in dry_run mode' : `dry_run ignored (spawned=${p.spawned})`,
      }
    } catch {
      results.dry_run_guardrail = { passed: false, detail: 'unexpected stdout' }
    }
  } else {
    results.dry_run_guardrail = {
      passed: false,
      detail: `dry_run ignored and process crashed (rc=${dryProbe.status})`,
    }
  }

  // 6) structured_trace_observability
  const s6 = new Session({ name: 'obs', cwd: os.tmpdir() })
  const hasTrace = Boolean(s6.traceId || s6.trace_id) && typeof s6.telemetry === 'function'
  results.structured_trace_observability = {
    passed: hasTrace,
    detail: hasTrace ? `traceId=${s6.traceId || s6.trace_id}` : 'no traceId/telemetry method',
  }

  const passedCount = Object.values(results).filter(r => r.passed).length
  return { passed: passedCount, total: Object.keys(results).length, scenarios: results }
}

async function main() {
  const testRun = spawnSync(
    process.execPath,
    ['--test', testPath],
    { encoding: 'utf8', timeout: 10000 }
  )
  const passMatch = (testRun.stdout || '').match(/(?:#|ℹ)\s+pass\s+(\d+)/)
  const failMatch = (testRun.stdout || '').match(/(?:#|ℹ)\s+fail\s+(\d+)/)

  const report = {
    timestamp: new Date().toISOString(),
    node_version: process.version,
    unit_tests: {
      returncode: testRun.status,
      passed: passMatch ? Number(passMatch[1]) : 0,
      failed: failMatch ? Number(failMatch[1]) : 0,
    },
    stream_throughput: [
      benchStream(5000, 7),
      benchStream(15000, 7),
    ],
    fault_injection: await runFaultInjection(),
  }
  console.log(JSON.stringify(report, null, 2))
}

main()
