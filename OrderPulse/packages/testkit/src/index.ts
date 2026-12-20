import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';

export interface StartedConsul {
  container: StartedTestContainer;
  addr: string;
  stop: () => Promise<void>;
}

/**
 * Starts a Consul dev container for integration tests.
 */
export async function startConsulContainer(): Promise<StartedConsul> {
  const container = await new GenericContainer('hashicorp/consul:latest')
    .withCommand(['agent', '-dev', '-client=0.0.0.0'])
    .withExposedPorts(8500)
    .withWaitStrategy(Wait.forHttp('/v1/status/leader', 8500).forStatusCode(200))
    .start();

  const host = container.getHost();
  const port = container.getMappedPort(8500);
  return {
    container,
    addr: `${host}:${port}`,
    stop: async () => {
      await container.stop();
    },
  };
}

/**
 * Polls `predicate` until it returns a truthy value or throws after `timeoutMs`.
 */
export async function waitFor<T>(
  predicate: () => Promise<T | null | undefined | false>,
  timeoutMs = 15000,
  intervalMs = 200,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: unknown;
  while (Date.now() < deadline) {
    try {
      const val = await predicate();
      if (val) {
        return val;
      }
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms${lastErr ? `: ${String(lastErr)}` : ''}`);
}
