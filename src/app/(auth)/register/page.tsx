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
    .min(2, "Tên workspace phải có ít nhất 2 ký tự.")
    .max(80),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const router = useRouter();
  const t = getMessages("vi");
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
  });

  async function onSubmit(values: RegisterFormValues) {
    setServerError(null);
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

      // Create initial workspace using the newly established session cookie
      const wsRes = await fetch("/api/v1/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.workspaceName,
          timezone: "Asia/Ho_Chi_Minh",
          locale: "vi",
        }),
      });

      if (!wsRes.ok) {
        // User account exists; redirect to dashboard where WorkspaceOnboarding can finish setup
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
        <CardDescription>{t.auth.registerSubtitle}</CardDescription>
      </CardHeader>
      <CardContent>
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
