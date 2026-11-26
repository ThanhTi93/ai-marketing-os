"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Building2, Loader2 } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";

const onboardingSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Tên workspace phải có ít nhất 2 ký tự.")
    .max(80, "Tên workspace tối đa 80 ký tự."),
  timezone: z.string().min(1).default("Asia/Ho_Chi_Minh"),
});

type OnboardingFormValues = z.input<typeof onboardingSchema>;

export function WorkspaceOnboarding() {
  const router = useRouter();
  const [serverError, setServerError] = React.useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<OnboardingFormValues>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: {
      name: "",
      timezone: "Asia/Ho_Chi_Minh",
    },
  });

  async function onSubmit(values: OnboardingFormValues) {
    setServerError(null);
    try {
      const res = await fetch("/api/v1/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.name,
          timezone: values.timezone ?? "Asia/Ho_Chi_Minh",
          locale: "vi",
        }),
      });
      const payload = (await res.json()) as {
        success: boolean;
        error?: { message?: string };
      };
      if (!res.ok || !payload.success) {
        setServerError(
          payload.error?.message ?? "Không thể tạo workspace. Vui lòng thử lại.",
        );
        return;
      }
      router.refresh();
    } catch {
      setServerError("Lỗi kết nối máy chủ. Vui lòng thử lại.");
    }
  }

  return (
    <div className="mx-auto max-w-lg py-10">
      <Card>
        <CardHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-accent text-accent-foreground">
            <Building2 className="h-5 w-5" />
          </div>
          <CardTitle>Khởi tạo Workspace đầu tiên</CardTitle>
          <CardDescription>
            Mỗi doanh nghiệp hoặc thương hiệu được cô lập dữ liệu hoàn toàn trong
            một Workspace riêng biệt.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ws-name">Tên Workspace doanh nghiệp</Label>
              <Input
                id="ws-name"
                placeholder="Ví dụ: Công ty ABC Marketing"
                {...register("name")}
              />
              {errors.name && (
                <p className="text-xs text-destructive">{errors.name.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ws-tz">Múi giờ vận hành</Label>
              <Input
                id="ws-tz"
                {...register("timezone")}
              />
            </div>

            {serverError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/60 dark:text-red-300">
                {serverError}
              </div>
            )}

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Tạo Workspace & Bắt đầu
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
