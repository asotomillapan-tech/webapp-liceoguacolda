import { FormEvent, useState } from "react";
import { motion } from "motion/react";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  Mail,
  UserCheck,
} from "lucide-react";
import {
  AuthStatusResponse,
  AuthUser,
  bootstrapAdmin,
  loginWithPassword,
  setAuthToken,
} from "../utils/api";
import { GuacoldaCrest } from "./GuacoldaCrest";
import { PWAInstallButton } from "./PWAInstallButton";

interface LoginViewProps {
  authStatus: AuthStatusResponse | null;
  statusError: string | null;
  onAuthenticated: (user: AuthUser) => void;
  onRetryStatus: () => void;
}

export function LoginView({
  authStatus,
  statusError,
  onAuthenticated,
  onRetryStatus,
}: LoginViewProps) {
  const isSetup = Boolean(authStatus?.needsAdminSetup);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("Coordinación Técnico Pedagógica");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isSetup && password !== confirmPassword) {
      setError("Las contraseñas no coinciden.");
      return;
    }

    setSubmitting(true);
    try {
      const res = isSetup
        ? await bootstrapAdmin({ email, name, password, rememberMe })
        : await loginWithPassword({ email, password, rememberMe });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo completar el acceso. Intenta nuevamente."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[#F6F7F9] flex flex-col">
      {/* Minimal Top Bar aligned cleanly with the login card */}
      <header className="w-full max-w-[960px] mx-auto px-4 sm:px-6 lg:px-0 pt-[calc(1.25rem+env(safe-area-inset-top,0px))] sm:pt-[calc(1.75rem+env(safe-area-inset-top,0px))] pb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <GuacoldaCrest variant="shield" className="h-9 sm:h-10 w-auto shrink-0" />
          <div className="min-w-0">
            <p className="font-display text-sm sm:text-base font-bold text-[#111318] leading-tight truncate">
              Intranet Liceo Guacolda
            </p>
            <p className="text-[11px] sm:text-xs text-[#6B7280] truncate">
              Chol-Chol · Acceso institucional
            </p>
          </div>
        </div>
        <div className="hidden sm:block shrink-0">
          <PWAInstallButton compact />
        </div>
      </header>

      {/* Main Split Card */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 lg:px-0 py-4 sm:py-8">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: "easeOut" }}
          className="w-full max-w-[960px] grid grid-cols-1 lg:grid-cols-12 rounded-[28px] bg-white border border-black/8 overflow-hidden shadow-[0_24px_60px_rgba(17,19,24,0.08)]"
        >
          {/* Left Institutional Panel */}
          <div className="lg:col-span-5 bg-[#111318] text-white p-5 sm:p-8 lg:p-9 flex flex-col justify-between gap-4 sm:gap-7 relative overflow-hidden">
            <div
              aria-hidden="true"
              className="absolute -right-14 -bottom-14 h-56 w-56 rounded-full bg-[#A5000E]/25 blur-2xl pointer-events-none"
            />
            <div className="relative z-10 space-y-2.5 sm:space-y-4">
              <p className="text-[11px] font-medium tracking-wide text-[#FCA5A5]">
                Acceso gestionado por Administración · Chol-Chol
              </p>
              <div className="space-y-1.5 sm:space-y-2.5">
                <h1 className="font-display text-xl sm:text-2xl lg:text-3xl font-bold tracking-tight leading-tight text-balance">
                  Intranet Liceo Guacolda
                </h1>
                <p className="text-xs sm:text-sm text-white/75 leading-relaxed">
                  Horarios escolares (42 hrs), asistencia mensual, calificaciones,
                  seguimiento Decreto 67 y calendario académico en tiempo real.
                </p>
              </div>
            </div>

            <div className="hidden sm:block relative z-10 pt-4 border-t border-white/10 text-xs text-white/72">
              <div className="flex items-start gap-2.5">
                <UserCheck className="h-4 w-4 text-[#FCA5A5] shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">
                  Uso exclusivo para docentes, inspectores, convivencia educativa y
                  directivos registrados por Coordinación Técnico Pedagógica.
                </p>
              </div>
            </div>
          </div>

          {/* Right Form Panel */}
          <div className="lg:col-span-7 p-5 sm:p-8 lg:p-10 flex flex-col justify-center">
            {statusError ? (
              <div className="space-y-4">
                <div className="rounded-2xl bg-[#FDF2F2] border border-[#FECACA] p-4 flex items-start gap-3 text-xs text-[#991B1B]">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">No se pudo conectar con el servidor</p>
                    <p className="mt-1">{statusError}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onRetryStatus}
                    className="min-h-[44px] px-5 rounded-xl bg-[#111318] text-white text-sm font-semibold hover:bg-[#262932] transition-colors"
                  >
                    Reintentar conexión
                  </button>
                  <button
                    type="button"
                    onClick={() => window.location.reload()}
                    className="min-h-[44px] px-5 rounded-xl border border-black/15 bg-white text-[#111318] text-sm font-semibold hover:bg-[#F6F7F9] transition-colors"
                  >
                    Recargar página
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="space-y-1">
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-[#111318]">
                    {isSetup
                      ? "Activación inicial de Administrador"
                      : "Iniciar sesión"}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#6B7280]">
                    {isSetup
                      ? "Define la contraseña inicial de la cuenta administradora. Luego solo Administración podrá crear nuevas cuentas docentes."
                      : "Ingresa con tu correo institucional y la contraseña asignada por Administración."}
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl bg-[#FDF2F2] border border-[#FECACA] px-4 py-3 flex items-center gap-2.5 text-xs font-medium text-[#991B1B]"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}

                {isSetup && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="login-name"
                      className="block text-xs font-semibold text-[#111318]"
                    >
                      Nombre o unidad
                    </label>
                    <input
                      id="login-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3.5 text-sm text-[#111318] focus:bg-white focus:border-[#111318] focus:outline-none transition-colors"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-semibold text-[#111318]"
                  >
                    Correo electrónico
                  </label>
                  <div className="relative">
                    <Mail
                      className="h-4 w-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nombre@liceoguacolda.cl"
                      className="w-full min-h-[44px] rounded-xl bg-[#F6F7F9] border border-black/10 pl-10 pr-3 text-xs sm:text-sm text-[#111318] placeholder:text-[#9CA3AF] focus:bg-white focus:border-[#111318] focus:outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-[#111318]"
                  >
                    {isSetup ? "Nueva contraseña (mínimo 6 caracteres)" : "Contraseña"}
                  </label>
                  <div className="relative">
                    <Lock
                      className="h-4 w-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={isSetup ? "new-password" : "current-password"}
                      required
                      minLength={isSetup ? 6 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full min-h-[44px] rounded-xl bg-[#F6F7F9] border border-black/10 pl-10 pr-11 text-sm text-[#111318] placeholder:text-[#9CA3AF] focus:bg-white focus:border-[#111318] focus:outline-none transition-colors"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Ocultar contraseña" : "Ver contraseña"}
                      className="h-9 w-9 rounded-lg flex items-center justify-center text-[#6B7280] hover:text-[#111318] absolute right-1.5 top-1/2 -translate-y-1/2"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {isSetup && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="login-confirm-password"
                      className="block text-xs font-semibold text-[#111318]"
                    >
                      Confirmar contraseña
                    </label>
                    <input
                      id="login-confirm-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repite la contraseña"
                      className="w-full min-h-[44px] rounded-xl bg-[#F6F7F9] border border-black/10 px-3.5 text-sm text-[#111318] placeholder:text-[#9CA3AF] focus:bg-white focus:border-[#111318] focus:outline-none transition-colors"
                    />
                  </div>
                )}

                <label className="flex items-start gap-2.5 cursor-pointer select-none pt-0.5">
                  <input
                    id="login-remember-me"
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-black/20 accent-[#A5000E] shrink-0"
                  />
                  <span className="text-xs text-[#374151] leading-snug">
                    <span className="font-semibold text-[#111318] block">
                      Mantener sesión iniciada
                    </span>
                    <span className="text-[11px] text-[#6B7280]">
                      Mantiene tu acceso abierto en este dispositivo hasta que cierres sesión.
                    </span>
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[46px] rounded-xl bg-[#A5000E] hover:bg-[#8C000C] disabled:opacity-60 text-white text-sm font-semibold transition-colors shadow-[0_8px_20px_rgba(165,0,14,0.18)]"
                >
                  {submitting
                    ? "Verificando..."
                    : isSetup
                      ? "Crear cuenta administradora e ingresar"
                      : "Entrar a la Intranet"}
                </button>

                <p className="text-[11px] text-[#6B7280] text-center leading-relaxed">
                  No existe registro público. Si olvidaste tu contraseña o necesitas acceso,
                  solicítalo a Coordinación Técnico Pedagógica.
                </p>
              </form>
            )}
          </div>
        </motion.div>
      </main>

      <footer className="w-full max-w-[960px] mx-auto px-4 sm:px-6 lg:px-0 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] flex flex-col items-center gap-3 text-center text-xs text-[#6B7280]">
        <div className="sm:hidden">
          <PWAInstallButton compact />
        </div>
        <p>Liceo Intercultural Técnico Profesional Guacolda · Chol-Chol</p>
      </footer>
    </div>
  );
}
