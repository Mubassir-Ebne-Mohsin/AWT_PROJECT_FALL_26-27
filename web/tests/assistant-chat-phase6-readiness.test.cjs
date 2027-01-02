const test = require("node:test");
const assert = require("node:assert/strict");
const React = require("react");
const { JSDOM } = require("jsdom");

const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
  url: "http://localhost:3000/dashboard",
});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.Node = dom.window.Node;
globalThis.Element = dom.window.Element;
dom.window.Element.prototype.scrollTo = () => {};
globalThis.Event = dom.window.Event;
globalThis.KeyboardEvent = dom.window.KeyboardEvent;
globalThis.MouseEvent = dom.window.MouseEvent;
globalThis.CustomEvent = dom.window.CustomEvent;
globalThis.DOMException = dom.window.DOMException;
globalThis.AbortController = dom.window.AbortController;
globalThis.AbortSignal = dom.window.AbortSignal;
Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

require.cache[require.resolve("next/navigation")] = {
  exports: {
    usePathname: () => "/dashboard",
    useRouter: () => ({ push() {}, replace() {}, back() {}, forward() {}, refresh() {}, prefetch() {} }),
    useSearchParams: () => new URLSearchParams(),
  },
};
require.cache[require.resolve("next/link")] = {
  exports: {
    __esModule: true,
    default: ({ href, children, ...rest }) => React.createElement("a", { href, ...rest }, children),
  },
};

const { createRoot } = require("react-dom/client");
const { act } = require("react");
const { UiProvider, useUi } = require("../src/components/shell/ui-provider.tsx");
const { AiPanel } = require("../src/components/shell/ai-panel.tsx");
const { setChatTransportForTests } = require("../src/lib/assistant-chat.ts");
const { getAssistantChatStatus } = require("../src/lib/api/ai-chat.ts");
const { adoptSession, dropSession } = require("../src/lib/api/client.ts");

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 25));
}

function OpenChatHarness({ panelKey = "k1" }) {
  const { setUI } = useUi();
  React.useEffect(() => {
    setUI({ ai: "chat" });
  }, [setUI]);
  return React.createElement(AiPanel, { key: panelKey });
}

test("getAssistantChatStatus returns ready:true only on valid server response and fails closed on errors", async () => {
  const origFetch = globalThis.fetch;
  adoptSession({
    accessToken: "synth-p6-token",
    user: { id: "u-p6", email: "p6@example.test", displayName: "P6" },
  });
  try {
    globalThis.fetch = async (url, init) => {
      assert.match(String(url), /\/ai\/chat\/status$/);
      assert.equal(init.method, "GET");
      return new Response(JSON.stringify({ data: { ready: true } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    assert.deepEqual(await getAssistantChatStatus(), { ready: true });

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ data: { ready: false } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    assert.deepEqual(await getAssistantChatStatus(), { ready: false });

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { code: "UNAVAILABLE", message: "off" } }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    assert.deepEqual(await getAssistantChatStatus(), { ready: false });

    globalThis.fetch = async () => {
      throw new Error("network down");
    };
    assert.deepEqual(await getAssistantChatStatus(), { ready: false });

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ data: { ready: "yes" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    assert.deepEqual(await getAssistantChatStatus(), { ready: false });
  } finally {
    globalThis.fetch = origFetch;
    dropSession();
  }
});

test("AiPanel stays disabled when server reports ready:false and enables Send only when server reports ready:true", async () => {
  const origFetch = globalThis.fetch;
  setChatTransportForTests(null);
  adoptSession({
    accessToken: "synth-p6-ui",
    user: { id: "u-p6-ui", email: "p6ui@example.test", displayName: "P6 UI" },
  });

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  try {
    // 1. Server reports ready: false -> Send stays disabled and offline banner stays visible.
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ data: { ready: false } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    await act(async () => {
      root.render(React.createElement(UiProvider, null, React.createElement(OpenChatHarness, { panelKey: "off" })));
      await flush();
    });
    assert.match(container.textContent, /Live chat is off/i);
    assert.equal(container.querySelector('button[aria-label="Send"]').disabled, true);

    // 2. Server reports ready: true -> offline banner disappears and Send becomes enabled once draft is typed.
    let postCalls = 0;
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith("/ai/chat/status")) {
        return new Response(JSON.stringify({ data: { ready: true } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (String(url).endsWith("/ai/chat") && init.method === "POST") {
        postCalls += 1;
        return new Response(
          JSON.stringify({
            data: {
              kind: "answer",
              answer: "p95 is the 95th percentile latency.",
              sources: [{ id: "p95", title: "p95 latency", excerpt: "95 out of 100 requests.", lesson: "/learn/p95" }],
              followUps: ["Why does p95 spike?"],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    await act(async () => {
      root.render(React.createElement(UiProvider, null, React.createElement(OpenChatHarness, { panelKey: "on" })));
      await flush();
    });
    assert.doesNotMatch(container.textContent, /Live chat is off/i);

    const input = container.querySelector('input[aria-label="Draft a chat question"]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    await act(async () => {
      setter.call(input, "How does p95 change under load?");
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
    const sendBtn = container.querySelector('button[aria-label="Send"]');
    assert.equal(sendBtn.disabled, false);

    const form = container.querySelector("form.ai-input");
    await act(async () => {
      form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
      await flush();
    });
    assert.equal(postCalls, 1);
    assert.match(container.textContent, /95th percentile latency/);
  } finally {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    globalThis.fetch = origFetch;
    dropSession();
  }
});
