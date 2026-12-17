"use client";

import dynamic from "next/dynamic";
import { Button } from "@/app/components/rd/button";
import { DomainModuleBoundary } from "../domain-views/domain-module-state";

// A restored session needs neither the sign-in form nor the enrollment QR encoder.
const LoginForm = dynamic(() => import("./login-gate").then(m => m.LoginGate), {
  loading: () => <div aria-busy="true" className="rd-gate">正在打开登录页…</div>,
});

export function LoginGate({ onAuthenticated }: { onAuthenticated?: () => void }) {
  return (
    <DomainModuleBoundary fallback={
      <div role="alert" className="rd-gate rd-gate-recovery">
        <strong>登录页暂时无法加载</strong>
        <Button variant="primary" onClick={() => window.location.reload()}>重新加载页面</Button>
      </div>
    }>
      <LoginForm onAuthenticated={onAuthenticated} />
    </DomainModuleBoundary>
  );
}
