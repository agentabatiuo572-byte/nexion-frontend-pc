"use client";

/**
 * LoginGate — 后台账号密码登录。
 */
import type { FormEvent } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { Loader2, LockKeyhole, LogIn, ShieldCheck, UserRound } from "lucide-react";
import { ThemeToggle } from "@/app/components/rd/theme-switch";
import { changeAdminPassword, currentAdminSession, loginAdmin, verifyAdminMfa, type AdminMfaChallenge, type LoginResult } from "@/lib/admin/auth-client";
import { completeInteractiveLogin } from "@/lib/admin/login-completion";
import { canAccessResolvedPath, resolveVisibleDomains } from "@/lib/nav/console-nav";
import { B0_SUPPORT_TODO_PATH } from "@/lib/admin/b0-access";
import { preloadPage } from "../domain-views/page-modules";
import { createTotpEnrollmentQrDataUrl } from "@/lib/admin/mfa-enrollment-qr";
import { useAdminAuth } from "@/lib/store/admin-auth";

function strongPassword(value: string) {
  const normalized = value.trim();
  return normalized.length >= 16
    && /[a-z]/.test(normalized)
    && /[A-Z]/.test(normalized)
    && /\d/.test(normalized)
    && /[^A-Za-z0-9]/.test(normalized);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function LoginGate({ onAuthenticated }: { onAuthenticated?: () => void } = {}) {
  const signIn = useAdminAuth((s) => s.signIn);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [mfaChallenge, setMfaChallenge] = useState<AdminMfaChallenge | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaExpiresAt, setMfaExpiresAt] = useState(0);
  const [pendingLogin, setPendingLogin] = useState<LoginResult | null>(null);
  const [currentPasswordForChange, setCurrentPasswordForChange] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submissionInFlight = useRef(false);
  useEffect(() => {
    if (!mfaChallenge || !mfaExpiresAt || submitting) return;
    const timer = window.setTimeout(() => {
      if (submissionInFlight.current) return;
      setMfaChallenge(null);
      setMfaCode("");
      setMfaExpiresAt(0);
      setCurrentPasswordForChange("");
      setError("本次身份验证已过期，请重新登录后再验证。");
    }, Math.max(0, mfaExpiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [mfaChallenge, mfaExpiresAt, submitting]);
  const enrollmentQrDataUrl = useMemo(
    () => mfaChallenge?.mode === "ENROLL"
      ? createTotpEnrollmentQrDataUrl(mfaChallenge.provisioningUri)
      : null,
    [mfaChallenge],
  );

  async function finishInteractiveLogin(result: LoginResult) {
    await completeInteractiveLogin(signIn, result, {
      readAuthoritativeSession: currentAdminSession,
    });
    const { session } = useAdminAuth.getState();
    if (session?.authorities.includes("service_m1_read") && canAccessResolvedPath(resolveVisibleDomains(session), B0_SUPPORT_TODO_PATH)) {
      preloadPage("M1");
    }
    setError("");
    onAuthenticated?.();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionInFlight.current) return;
    const normalizedUsername = username.trim();
    if (!normalizedUsername || !password) {
      setError("请输入账号和密码");
      return;
    }

    submissionInFlight.current = true;
    setSubmitting(true);
    setError("");
    try {
      const result = await loginAdmin(normalizedUsername, password);
      setCurrentPasswordForChange(password);
      setPassword("");
      setMfaCode("");
      if (result.loginResult) {
        if (result.loginResult.session.passwordChangeRequired) {
          setPendingLogin(result.loginResult);
          setNewPassword("");
          setConfirmPassword("");
          return;
        }
        setCurrentPasswordForChange("");
        setUsername("");
        await finishInteractiveLogin(result.loginResult);
        return;
      }
      if (!result.mfaChallenge) {
        throw new Error("登录状态无效，请重试");
      }
      setMfaChallenge(result.mfaChallenge);
      setMfaExpiresAt(Date.now() + Math.max(0, Number(result.mfaChallenge.expiresInSeconds) || 0) * 1000);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      submissionInFlight.current = false;
      setSubmitting(false);
    }
  }

  async function handleMfaSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionInFlight.current) return;
    if (mfaChallenge && Date.now() >= mfaExpiresAt) {
      restartEnrollment();
      setError("本次身份验证已过期，请重新登录后再验证。");
      return;
    }
    if (!mfaChallenge || !/^\d{6}$/.test(mfaCode.trim())) {
      setError("请输入身份验证器中的 6 位一次性验证码");
      return;
    }
    submissionInFlight.current = true;
    setSubmitting(true);
    setError("");
    try {
      const result = await verifyAdminMfa(mfaChallenge.challengeId, mfaCode);
      if (result.session.passwordChangeRequired) {
        setMfaChallenge(null);
        setMfaCode("");
        setPendingLogin(result);
        setNewPassword("");
        setConfirmPassword("");
        return;
      }
      await finishInteractiveLogin(result);
      setMfaChallenge(null);
      setMfaCode("");
      setCurrentPasswordForChange("");
      setUsername("");
    } catch (err) {
      const code = err instanceof Error && "code" in err ? String(err.code) : "";
      if (code === "ADMIN_MFA_CHALLENGE_INVALID" || code === "ADMIN_MFA_CODE_REPLAYED") restartEnrollment();
      setMfaCode("");
      setError(errorMessage(err));
    } finally {
      submissionInFlight.current = false;
      setSubmitting(false);
    }
  }

  function restartEnrollment() {
    setMfaChallenge(null);
    setMfaCode("");
    setMfaExpiresAt(0);
    setCurrentPasswordForChange("");
    setError("");
  }

  async function handlePasswordChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionInFlight.current) return;
    if (!pendingLogin || !currentPasswordForChange) {
      setError("请先使用初始密码登录");
      setPendingLogin(null);
      return;
    }
    if (!strongPassword(newPassword)) {
      setError("新密码至少 16 位，且必须包含大小写字母、数字和符号");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一致");
      return;
    }

    submissionInFlight.current = true;
    setSubmitting(true);
    setError("");
    try {
      const result = await changeAdminPassword(currentPasswordForChange, newPassword);
      await finishInteractiveLogin(result);
      setPendingLogin(null);
      setCurrentPasswordForChange("");
      setNewPassword("");
      setConfirmPassword("");
      setUsername("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      submissionInFlight.current = false;
      setSubmitting(false);
    }
  }

  const changingPassword = !!pendingLogin;
  const verifyingMfa = !!mfaChallenge;
  const enrollmentUnavailable = mfaChallenge?.mode === "ENROLL"
    && !enrollmentQrDataUrl;

  return (
    <div
      className="flex h-screen w-screen items-center justify-center p-6"
      style={{ background: "var(--rd-bg)" }}
    >
      <ThemeToggle floating />
      <form
        onSubmit={changingPassword ? handlePasswordChange : verifyingMfa ? handleMfaSubmit : handleSubmit}
        className="w-full max-w-sm rounded-[var(--admin-radius)] p-7"
        style={{
          background: "var(--rd-panel)",
                  }}
      >
        <span className="uvel-logo-mark uvel-logo-mark--login rd-logo-dark" aria-hidden>
          <Image src="/uvel-mark-dark.png" width={36} height={36} alt="" loading="eager" />
        </span>
        <Image className="rd-logo-lockup" src="/uvel-lockup-on-light.png" width={103} height={36} alt="" aria-hidden loading="eager" unoptimized />
        <h1 className="font-display mt-4 text-[20px]" style={{ color: "var(--rd-text)" }}>
          {changingPassword ? "首次登录修改密码" : verifyingMfa ? "两步验证" : "UVEL 运营控制台登录"}
        </h1>
        <p className="mt-1 text-[12.5px]" style={{ color: "var(--rd-text-3)" }}>
          {changingPassword
            ? `登录名 ${pendingLogin?.session.username ?? ""}`
            : verifyingMfa
              ? mfaChallenge?.mode === "ENROLL" ? "首次登录，请先绑定身份验证器" : "请输入身份验证器生成的一次性验证码"
              : "请输入后台账号和密码"}
        </p>

        {!changingPassword && !verifyingMfa ? (
          <>
            <label className="mt-5 block text-[12px]" style={{ color: "var(--rd-text-3)" }}>
              账号
            </label>
            <div
              className="mt-1.5 flex items-center gap-2 rounded-[9px] px-3"
              style={{
                background: "var(--rd-control)",
                color: "var(--rd-text)",
              }}
            >
              <UserRound size={15} style={{ color: "var(--rd-text-3)" }} aria-hidden />
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                aria-label="账号"
                className="min-w-0 flex-1 bg-transparent py-2 text-[13px] login-field"
                style={{ color: "var(--rd-text)" }}
              />
            </div>

            <label className="mt-4 block text-[12px]" style={{ color: "var(--rd-text-3)" }}>
              密码
            </label>
            <div
              className="mt-1.5 flex items-center gap-2 rounded-[9px] px-3"
              style={{
                background: "var(--rd-control)",
                color: "var(--rd-text)",
              }}
            >
              <LockKeyhole size={15} style={{ color: "var(--rd-text-3)" }} aria-hidden />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                aria-label="密码"
                className="min-w-0 flex-1 bg-transparent py-2 text-[13px] login-field"
                style={{ color: "var(--rd-text)" }}
              />
            </div>
          </>
        ) : verifyingMfa ? (
          <>
            <button type="button" disabled={submitting} onClick={restartEnrollment} className="mt-3 text-[12px] underline underline-offset-2">
              重新登录
            </button>
            {mfaChallenge?.mode === "ENROLL" && enrollmentQrDataUrl && (
              <div
                className="mt-5 rounded-[9px] p-3 text-center text-[12px]"
                style={{ background: "var(--rd-control)", color: "var(--rd-text-2)" }}
              >
                <p>打开 Google Authenticator，点击“+”并扫描二维码：</p>
                <img
                  src={enrollmentQrDataUrl}
                  alt="Google Authenticator 绑定二维码"
                  className="mx-auto mt-3 block max-w-full rounded-[6px] bg-white"
                  style={{ imageRendering: "pixelated" }}
                />
              </div>
            )}
            {enrollmentUnavailable ? (
              <div className="mt-5 rounded-[9px] p-3 text-[12px]" role="alert" style={{ background: "color-mix(in srgb, var(--rd-danger) 10%, transparent)", color: "var(--rd-danger)" }}>
                <p>无法生成绑定信息，请返回登录页重新获取。</p>
                <button type="button" onClick={restartEnrollment} className="mt-3 underline underline-offset-2">
                  返回登录重新获取
                </button>
              </div>
            ) : (
              <>
                <label className="mt-5 block text-[12px]" style={{ color: "var(--rd-text-3)" }}>
                  一次性验证码
                </label>
                <div className="mt-1.5 flex items-center gap-2 rounded-[9px] px-3" style={{ background: "var(--rd-control)", color: "var(--rd-text)" }}>
                  <ShieldCheck size={15} style={{ color: "var(--rd-text-3)" }} aria-hidden />
                  <input
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    autoComplete="one-time-code"
                    aria-label="一次性验证码"
                    className="min-w-0 flex-1 bg-transparent py-2 font-mono text-[15px] tracking-[0.25em] login-field"
                  />
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <label className="mt-5 block text-[12px]" style={{ color: "var(--rd-text-3)" }}>
              新密码
            </label>
            <div
              className="mt-1.5 flex items-center gap-2 rounded-[9px] px-3"
              style={{
                background: "var(--rd-control)",
                color: "var(--rd-text)",
              }}
            >
              <LockKeyhole size={15} style={{ color: "var(--rd-text-3)" }} aria-hidden />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                aria-label="新密码"
                className="min-w-0 flex-1 bg-transparent py-2 text-[13px] login-field"
                style={{ color: "var(--rd-text)" }}
              />
            </div>
            <label className="mt-4 block text-[12px]" style={{ color: "var(--rd-text-3)" }}>
              确认新密码
            </label>
            <div
              className="mt-1.5 flex items-center gap-2 rounded-[9px] px-3"
              style={{
                background: "var(--rd-control)",
                color: "var(--rd-text)",
              }}
            >
              <ShieldCheck size={15} style={{ color: "var(--rd-text-3)" }} aria-hidden />
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                aria-label="确认新密码"
                className="min-w-0 flex-1 bg-transparent py-2 text-[13px] login-field"
                style={{ color: "var(--rd-text)" }}
              />
            </div>
          </>
        )}

        {error && (
          <p role="alert" aria-live="polite" className="mt-3 rounded-[8px] px-3 py-2 text-[12px]" style={{ background: "color-mix(in srgb, var(--rd-danger) 10%, transparent)", color: "var(--rd-danger)" }}>
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || enrollmentUnavailable}
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-[10px] py-2.5 text-[13.5px] font-medium transition-opacity hover:opacity-90 active:opacity-80 disabled:cursor-not-allowed disabled:opacity-60"
          style={{ background: "var(--rd-brand)", color: "var(--rd-text-on-brand)" }}
        >
          {submitting ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <LogIn size={16} aria-hidden />}
          {changingPassword ? "确认修改并进入" : verifyingMfa ? "验证并进入" : "继续"}
        </button>
      </form>
    </div>
  );
}
