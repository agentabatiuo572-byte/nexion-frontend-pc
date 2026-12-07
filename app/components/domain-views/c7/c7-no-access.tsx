"use client";

/**
 * C7NoAccess：机器人管理三页的接口单独返回 403 时的整页兜底（画板 17，PG-22、ST-38）。
 * 外壳的无权限页管「菜单里没有这页」；这里管「外壳放行了，读取被后端拒绝」。样子和外壳那一页一样（shell.css 的 rd-no-access），
 * 「返回有权限的页面」回到首页，外壳再按账号带到能看的落地页。
 */
import { useEffect, useRef } from "react";
import Link from "next/link";
import { ShieldOff } from "lucide-react";
import { RdPage } from "@/app/components/rd";

export function C7NoAccess() {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => titleRef.current?.focus(), []);
  return (
    <RdPage className="c7-page">
      <div className="rd-no-access">
        <span className="rd-no-access-icon"><ShieldOff size={20} aria-hidden /></span>
        <h1 ref={titleRef} tabIndex={-1}>没有这个页面的查看权限</h1>
        <p>你的账号没有开通「机器人管理」，要用这页请联系超级管理员。</p>
        <Link className="rd-btn" data-variant="primary" data-size="md" href="/" prefetch={false}><span className="rd-btn-face">返回有权限的页面</span></Link>
      </div>
    </RdPage>
  );
}
