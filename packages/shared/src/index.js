// ── Benchmark Record ──
// ── Data Generation ──
export function generateRecord(index) {
    const id = crypto.randomUUID();
    return {
        id,
        name: `User ${index} ${id.slice(0, 8)}`,
        email: `user${index}_${id.slice(0, 6)}@testbench.dev`,
        age: 18 + (index % 62),
        score: Math.round((Math.random() * 100 + Number.EPSILON) * 100) / 100,
        tags: [`tag-${index % 10}`, `group-${index % 5}`, `level-${index % 3}`],
        metadata: {
            source: 'benchmark',
            batch: Math.floor(index / 100),
            nested: { value: index, flag: index % 2 === 0 },
        },
        created_at: new Date().toISOString(),
    };
}
export function generateRecords(count) {
    return Array.from({ length: count }, (_, i) => generateRecord(i));
}
// ── Stats Helpers ──
export function computeStats(timings) {
    const durations = timings.map((t) => t.durationMs).sort((a, b) => a - b);
    const n = durations.length;
    if (n === 0) {
        return { min: 0, max: 0, mean: 0, median: 0, p95: 0, p99: 0, stdDev: 0, totalMs: 0, opsPerSec: 0 };
    }
    const sum = durations.reduce((a, b) => a + b, 0);
    const mean = sum / n;
    const median = n % 2 === 0 ? (durations[n / 2 - 1] + durations[n / 2]) / 2 : durations[Math.floor(n / 2)];
    const p95 = durations[Math.ceil(n * 0.95) - 1];
    const p99 = durations[Math.ceil(n * 0.99) - 1];
    const variance = durations.reduce((acc, d) => acc + (d - mean) ** 2, 0) / n;
    const stdDev = Math.sqrt(variance);
    return {
        min: durations[0],
        max: durations[n - 1],
        mean: Math.round(mean * 1000) / 1000,
        median: Math.round(median * 1000) / 1000,
        p95: Math.round(p95 * 1000) / 1000,
        p99: Math.round(p99 * 1000) / 1000,
        stdDev: Math.round(stdDev * 1000) / 1000,
        totalMs: Math.round(sum * 1000) / 1000,
        opsPerSec: Math.round((n / (sum / 1000)) * 100) / 100,
    };
}
//# sourceMappingURL=index.js.map