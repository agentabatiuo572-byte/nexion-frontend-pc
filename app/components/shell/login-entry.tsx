"use client";

import dynamic from "next/dynamic";
import { DomainModuleBoundary, DomainModuleLoading } from "../domain-views/domain-module-state";

// A restored session needs neither the sign-in form nor the enrollment QR encoder.
const LoginForm = dynamic(() => import("./login-gate").then(m => m.LoginGate), { loading: DomainModuleLoading });

export function LoginGate({ onAuthenticated }: { onAuthenticated?: () => void }) {
  return <DomainModuleBoundary><LoginForm onAuthenticated={onAuthenticated} /></DomainModuleBoundary>;
}
