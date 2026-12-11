import { useEffect, useState } from "react";
import { useNavigate, Navigate, useLocation } from "react-router-dom";
import { useAuthStore } from "@/stores/authStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Mail, Lock, Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { adminLogin, type TwoFactorChallenge } from "@/services/authentication/adminAuthService";
import { TwoFactorLoginStep } from "@/components/TwoFactorLoginStep";
import { ResetPasswordDialog } from "@/components/ResetPasswordDialog";
import { REMEMBER_ME_KEY } from "@/stores/authStore";
import { graphqlErrorMessage } from "@/lib/graphqlErrors";
import i18n from "@/i18n";
import { consumeSignOutReason } from "@/lib/idleSessionChannel";
import diaspoplugLogo from "@/assets/diaspoplug-logo.svg";

export default function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const accessToken = useAuthStore((s) => s.accessToken);
  const expiresAt = useAuthStore((s) => s.expiresAt);
  const isSessionLive =
    !!accessToken && (expiresAt === null || Date.now() < expiresAt);
  const redirectTo =
    typeof (location.state as { from?: string } | null)?.from === "string"
      ? (location.state as { from: string }).from
      : "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [challenge, setChallenge] = useState<TwoFactorChallenge | null>(null);
  const [stepNotice, setStepNotice] = useState<string | null>(null);

  // After the set-password page: confirm once, then drop the flag from the address.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("passwordSet") !== "1") return;
    toast({
      title: i18n.t("setPassword.successTitle"),
      description: i18n.t("setPassword.successBody"),
    });
    params.delete("passwordSet");
    const rest = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : ""));
  }, []);

  // After an inactivity / expired sign-out: say why, once.
  useEffect(() => {
    const reason = consumeSignOutReason();
    if (!reason) return;
    const k = reason === "idle" ? "signedOutIdle" : "signedOutExpired";
    toast({ title: i18n.t(`idleSession.${k}Title`), description: i18n.t(`idleSession.${k}Body`) });
  }, []);

  if (isSessionLive) {
    return <Navigate to={redirectTo === "/login" ? "/" : redirectTo} replace />;
  }

  const validateForm = () => {
    const newErrors: { email?: string; password?: string } = {};
    
    if (!email) {
      newErrors.email = "Email is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      newErrors.email = "Please enter a valid email address";
    }
    
    if (!password) {
      newErrors.password = "Password is required";
    } else if (password.length < 8) {
      newErrors.password = "Password must be at least 8 characters";
    }
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!validateForm()) return;
    
    setIsLoading(true);

    try {
      // Write the remember-me flag BEFORE calling adminLogin so the auth store
      // can pick the correct storage backend when it initialises (resolveAuthStorage
      // is called at store-create time; subsequent logins re-hydrate the value).
      if (rememberMe) {
        localStorage.setItem(REMEMBER_ME_KEY, "1");
      } else {
        localStorage.removeItem(REMEMBER_ME_KEY);
      }

      const result = await adminLogin({ email, password });

      if (result.twoFactor) {
        setStepNotice(null);
        setChallenge(result.twoFactor);
        return;
      }

      if (!result.success) {
        toast({
          title: "Login failed",
          description: result.error ?? "Please check your credentials.",
          variant: "destructive",
        });
        return;
      }

      toast({
        title: "Login Successful",
        description: "Welcome back! Redirecting to dashboard...",
      });
      navigate(redirectTo === "/login" ? "/" : redirectTo);
    } catch (error) {
      const message =
        graphqlErrorMessage(error, "Unexpected error occurred");
      toast({
        title: "Something went wrong",
        description: message,
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignedIn = () => {
    toast({
      title: "Login Successful",
      description: "Welcome back! Redirecting to dashboard...",
    });
    navigate(redirectTo === "/login" ? "/" : redirectTo);
  };

  const handleBackToPassword = (message?: string) => {
    setChallenge(null);
    setPassword("");
    setStepNotice(message ?? null);
  };

  return (
    <div className="min-h-screen flex">
      {/* Left Side - Login Form */}
      <div className="flex-1 flex items-center justify-center p-4 sm:p-8 bg-background">
        <div className="w-full max-w-md space-y-8">
          {/* Logo */}
          <div className="text-center">
            {/* The logo carries the wordmark; the heading stays for screen readers. */}
            <img src={diaspoplugLogo} alt="" className="mx-auto mb-1 h-32 w-auto dark:rounded-2xl dark:bg-white dark:p-2" />
            <h1 className="sr-only">DiaspoPlug</h1>
            <p className="text-sm text-muted-foreground">Admin Portal</p>
          </div>

          {/* Login Card */}
          <Card className="border-border">
            <CardHeader className="space-y-1">
              <CardTitle className="text-xl">
                {challenge ? i18n.t("adminSecurity.login.title") : "Welcome back"}
              </CardTitle>
              <CardDescription>
                {challenge
                  ? i18n.t("adminSecurity.login.subtitle")
                  : "Sign in to your admin account to continue"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {challenge ? (
                <TwoFactorLoginStep
                  challenge={challenge}
                  onSignedIn={handleSignedIn}
                  onBack={handleBackToPassword}
                />
              ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                {stepNotice && (
                  <p role="alert" className="text-sm text-destructive">
                    {stepNotice}
                  </p>
                )}
                {/* Email Field */}
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="email"
                      type="email"
                      placeholder="Enter your admin email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={`pl-10 ${errors.email ? "border-destructive" : ""}`}
                      aria-label="Admin Email"
                      disabled={isLoading}
                    />
                  </div>
                  {errors.email && (
                    <p className="text-xs text-destructive">{errors.email}</p>
                  )}
                </div>

                {/* Password Field */}
                <div className="space-y-2">
                  <Label htmlFor="password">Password</Label>
                  <div className="relative">
                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      placeholder="Enter your password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={`pl-10 pr-10 ${errors.password ? "border-destructive" : ""}`}
                      aria-label="Admin Password"
                      disabled={isLoading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      tabIndex={-1}
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {errors.password && (
                    <p className="text-xs text-destructive">{errors.password}</p>
                  )}
                </div>

                {/* Remember Me & Forgot Password */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center space-x-2">
                    <Checkbox
                      id="remember"
                      checked={rememberMe}
                      onCheckedChange={(checked) => setRememberMe(!!checked)}
                    />
                    <label
                      htmlFor="remember"
                      className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
                    >
                      Remember me
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() => setForgotPasswordOpen(true)}
                    className="text-sm text-primary hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>

                {/* Login Button */}
                <Button
                  type="submit"
                  className="w-full"
                  disabled={isLoading}
                  aria-label="Login to Admin Dashboard"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Logging in...
                    </>
                  ) : (
                    "Login"
                  )}
                </Button>
              </form>
              )}

              {/* Security Note */}
              <p className="mt-4 text-xs text-center text-muted-foreground">
                Sessions expire after inactivity for security.
              </p>
            </CardContent>
          </Card>

          {/* Footer */}
          <p className="text-center text-xs text-muted-foreground">
            © 2024 DiaspoPlug. All rights reserved.
          </p>
        </div>
      </div>

      {/* Right Side - Illustration (Desktop Only) */}
      <div className="hidden lg:flex flex-1 items-center justify-center bg-gradient-to-br from-primary/10 via-primary/5 to-background p-12">
        <div className="max-w-lg text-center space-y-6">
          <div className="text-8xl">🌍</div>
          <h2 className="text-3xl font-bold text-foreground">
            Connect Your Community
          </h2>
          <p className="text-lg text-muted-foreground">
            Manage your diaspora association with powerful tools for members, events, opportunities, and more.
          </p>
          <div className="flex justify-center gap-4">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <div className="h-2 w-2 rounded-full bg-green-500" />
              Secure & Private
            </div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <div className="h-2 w-2 rounded-full bg-blue-500" />
              Real-time Updates
            </div>
          </div>
        </div>
      </div>

      {/* Forgot / Reset Password — two-step (request code → enter code + new password) */}
      <ResetPasswordDialog
        open={forgotPasswordOpen}
        onOpenChange={setForgotPasswordOpen}
        initialEmail={email}
      />
    </div>
  );
}