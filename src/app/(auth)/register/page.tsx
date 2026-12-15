"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, UserPlus } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { getMessages } from "@/lib/i18n";
import { signUp } from "@/modules/auth/auth-client";

const registerSchema = z.object({
  name: z.string().trim().min(2, "Họ tên phải có ít nhất 2 ký tự.").max(80),
  email: z.string().trim().email("Vui lòng nhập email hợp lệ."),
  password: z
    .string()
    .min(8, "Mật khẩu phải có ít nhất 8 ký tự.")
    .max(128, "Mật khẩu tối đa 128 ký tự."),
  workspaceName: z
    .string()
    .trim()
    .max(80)
    .optional(),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

interface InviteMetadata {
  workspaceId: string;
  workspaceName: string;
  roleSlug: string;
  roleName: string;
}

export default function RegisterPage() {
  const router = useRouter();
  const t = getMessages("vi");
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [inviteToken, setInviteToken] = React.useState<string | null>(null);
  const [inviteInfo, setInviteInfo] = React.useState<InviteMetadata | null>(
    null,
  );
  const [inviteError, setInviteError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("invite")?.trim();
    if (!token) return;
    setInviteToken(token);
    fetch(
      `/api/v1/workspaces/accept-invite?token=${encodeURIComponent(token)}`,
      { cache: "no-store" },
    )
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as {
          data?: InviteMetadata;
          error?: { message?: string };
        } | null;
        if (!res.ok || !json?.data) {
          setInviteError(
            json?.error?.message ?? "Liên kết mời không hợp lệ hoặc đã hết hạn.",
          );
          return;
        }
        setInviteInfo(json.data);
      })
      .catch(() => {
        setInviteError("Không thể kiểm tra liên kết mời.");
      });
  }, []);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
  });

  async function onSubmit(values: RegisterFormValues) {
    setServerError(null);
    const wsName = values.workspaceName?.trim() ?? "";
    if (!inviteToken && wsName.length < 2) {
      setServerError("Vui lòng nhập Tên Doanh nghiệp / Workspace (tối thiểu 2 ký tự).");
      return;
    }
    try {
      const signUpRes = await signUp.email({
        name: values.name,
        email: values.email.toLowerCase(),
        password: values.password,
      });

      if (signUpRes.error) {
        setServerError(
          signUpRes.error.message ??
            "Không thể đăng ký tài khoản. Email có thể đã tồn tại.",
        );
        return;
      }

      if (inviteToken) {
        const acceptRes = await fetch("/api/v1/workspaces/accept-invite", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: inviteToken }),
        });
        if (!acceptRes.ok) {
          const errJson = (await acceptRes.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          setServerError(
            errJson?.error?.message ??
              "Tài khoản đã tạo nhưng không thể tham gia workspace từ mã mời.",
          );
          return;
        }
        router.push("/");
        router.refresh();
        return;
      }

      // Create initial isolated workspace for standalone customer signup
      const wsRes = await fetch("/api/v1/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: wsName,
          timezone: "Asia/Ho_Chi_Minh",
          locale: "vi",
        }),
      });

      if (!wsRes.ok) {
        router.push("/");
        router.refresh();
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setServerError("Lỗi kết nối máy chủ. Vui lòng thử lại.");
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <UserPlus className="h-5 w-5" />
        </div>
        <CardTitle>{t.auth.registerTitle}</CardTitle>
        <CardDescription>
          {inviteInfo
            ? `Tham gia doanh nghiệp "${inviteInfo.workspaceName}" với vai trò ${inviteInfo.roleName}`
            : t.auth.registerSubtitle}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {inviteInfo && (
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300">
            Bạn đang đăng ký qua liên kết mời vào{" "}
            <strong>{inviteInfo.workspaceName}</strong> (Vai trò:{" "}
            <strong>{inviteInfo.roleName}</strong>).
          </div>
        )}
        {inviteError && (
          <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
            {inviteError}
          </div>
        )}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="reg-name">{t.auth.fullName}</Label>
            <Input
              id="reg-name"
              placeholder="Nguyễn Văn A"
              {...register("name")}
            />
            {errors.name && (
              <p className="text-xs text-destructive">{errors.name.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-email">{t.auth.email}</Label>
            <Input
              id="reg-email"
              type="email"
              autoComplete="email"
              placeholder="ban@doanhnghiep.vn"
              {...register("email")}
            />
            {errors.email && (
              <p className="text-xs text-destructive">{errors.email.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="reg-password">{t.auth.password}</Label>
            <Input
              id="reg-password"
              type="password"
              autoComplete="new-password"
              placeholder="Tối thiểu 8 ký tự"
              {...register("password")}
            />
            {errors.password && (
              <p className="text-xs text-destructive">
                {errors.password.message}
              </p>
            )}
          </div>

          {!inviteToken && (
            <div className="space-y-1.5">
              <Label htmlFor="reg-ws">{t.auth.workspaceName}</Label>
              <Input
                id="reg-ws"
                placeholder="Công ty ABC Marketing"
                {...register("workspaceName")}
              />
              {errors.workspaceName && (
                <p className="text-xs text-destructive">
                  {errors.workspaceName.message}
                </p>
              )}
            </div>
          )}

          {serverError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
              {serverError}
            </div>
          )}

          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
            {t.auth.signUp}
          </Button>
        </form>
      </CardContent>
      <CardFooter className="justify-center border-t border-border pt-4 text-xs text-muted-foreground">
        <span>
          {t.auth.hasAccount}{" "}
          <Link
            href="/login"
            className="font-medium text-primary hover:underline"
          >
            {t.auth.goToLogin}
          </Link>
        </span>
      </CardFooter>
    </Card>
  );
}
