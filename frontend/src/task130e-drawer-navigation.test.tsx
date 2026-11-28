// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { DrawerShell } from "./components/Dialog";
import { PageShell } from "./components/PageShell";

it("closes shared drawers on tab changes without a hash change and on hash navigation", async () => {
  const previous = location.href;
  history.replaceState(null, "", "#evolution?tab=route");
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  env.IS_REACT_ACT_ENVIRONMENT = true;
  let openDrawer!: () => void, changeTab!: () => void;
  function Harness() {
    const [tab, setTab] = useState("route");
    const [open, setOpen] = useState(true);
    openDrawer = () => setOpen(true);
    changeTab = () => setTab("review");
    return <PageShell page="evolution" resetKey={tab}>
      <DrawerShell open={open} onOpenChange={setOpen} title="R1-A"><p>保存的方案</p></DrawerShell>
    </PageShell>;
  }
  try {
    await act(async () => root.render(<Harness />));
    expect(document.querySelector('[role="dialog"]')).toBeTruthy();
    await act(async () => changeTab());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => openDrawer());
    expect(document.querySelector('[role="dialog"]')).toBeTruthy();
    await act(async () => {
      history.replaceState(null, "", "#evaluation?tab=cases");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    history.replaceState(null, "", previous);
    document.body.innerHTML = "";
  }
});
