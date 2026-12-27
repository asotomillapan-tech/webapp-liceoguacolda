import { Link } from "react-router-dom";
import { ArrowLeft, Database, Download, Lock, ShieldCheck } from "lucide-react";
import { GuacoldaCrest } from "./GuacoldaCrest";

export function PrivacyPolicyView() {
  return (
    <article className="max-w-3xl mx-auto space-y-6 sm:space-y-8 pb-6">
      {/* Header Banner */}
      <header className="rounded-[24px] sm:rounded-[28px] bg-[#F6F7F9] p-5 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-5">
        <GuacoldaCrest variant="shield" className="h-14 sm:h-16 w-auto shrink-0" />
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#A5000E]">
            Intranet Liceo Guacolda · Chol-Chol
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111318]">
            Política de Privacidad y Seguridad
          </h2>
          <p className="text-xs sm:text-sm text-[#6B7280]">
            Última actualización: diciembre de 2026 · Plataforma institucional con acceso por rol
          </p>
        </div>
      </header>

      {/* Core Highlights */}
      <section
        aria-label="Resumen de privacidad"
        className="grid grid-cols-1 sm:grid-cols-3 gap-4"
      >
        <div className="rounded-2xl bg-white border border-black/8 p-5 space-y-2">
          <Lock className="h-5 w-5 text-[#111318]" aria-hidden="true" />
          <h3 className="font-display text-sm font-bold text-[#111318]">
            Acceso controlado
          </h3>
          <p className="text-xs text-[#6B7280] leading-relaxed">
            No existe registro público. Las cuentas de docentes, profesores jefe y
            administración son creadas exclusivamente por Coordinación Técnico Pedagógica.
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-black/8 p-5 space-y-2">
          <Database className="h-5 w-5 text-[#111318]" aria-hidden="true" />
          <h3 className="font-display text-sm font-bold text-[#111318]">
            Turso y respaldo local
          </h3>
          <p className="text-xs text-[#6B7280] leading-relaxed">
            La información se almacena de forma estructurada en base de datos compatible
            con Turso (libSQL) y mantiene copia en caché del dispositivo para resiliencia.
          </p>
        </div>

        <div className="rounded-2xl bg-white border border-black/8 p-5 space-y-2">
          <ShieldCheck className="h-5 w-5 text-[#111318]" aria-hidden="true" />
          <h3 className="font-display text-sm font-bold text-[#111318]">
            Contraseñas cifradas
          </h3>
          <p className="text-xs text-[#6B7280] leading-relaxed">
            Las credenciales se almacenan mediante hash criptográfico único por usuario
            y las sesiones se validan en el servidor según el rol asignado.
          </p>
        </div>
      </section>

      {/* Detailed Sections */}
      <div className="rounded-[24px] sm:rounded-[28px] bg-white border border-black/8 divide-y divide-black/6">
        <section className="p-5 sm:p-7 space-y-2.5">
          <h3 className="font-display text-base font-bold text-[#111318]">
            1. Información gestionada
          </h3>
          <p className="text-sm text-[#4B5563] leading-relaxed">
            <strong className="font-semibold text-[#111318]">
              Intranet Liceo Guacolda
            </strong>{" "}
            gestiona horarios escolares, asignaturas, nóminas de estudiantes y
            calificaciones del Liceo Intercultural Técnico Profesional Guacolda de
            Chol-Chol. Los datos se utilizan exclusivamente para fines académicos y de
            coordinación pedagógica interna.
          </p>
        </section>

        <section className="p-5 sm:p-7 space-y-2.5">
          <h3 className="font-display text-base font-bold text-[#111318]">
            2. Permisos por rol
          </h3>
          <p className="text-sm text-[#4B5563] leading-relaxed">
            Cada docente edita únicamente las calificaciones de sus asignaturas y
            cursos asignados (salvo columnas bloqueadas por Administración). Los
            profesores jefe visualizan en solo lectura los promedios y horario de su
            curso de jefatura.
          </p>
        </section>

        <section className="p-5 sm:p-7 space-y-2.5">
          <h3 className="font-display text-base font-bold text-[#111318]">
            3. Reportes PDF y Excel
          </h3>
          <p className="text-sm text-[#4B5563] leading-relaxed">
            La generación de horarios, actas de calificaciones, informes de estudiantes
            y estadísticas se ejecuta directamente en el navegador del usuario autorizado.
          </p>
        </section>
      </div>

      {/* Footer Action */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <Link
          to="/"
          className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#111318] text-white text-xs sm:text-sm font-semibold hover:bg-[#262932] transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Volver al resumen</span>
        </Link>
        <Link
          to="/configuracion"
          className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl bg-[#F3F4F6] text-[#111318] text-xs sm:text-sm font-semibold hover:bg-[#E5E7EB] transition-colors whitespace-nowrap"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>Ir a Configuración</span>
        </Link>
      </div>
    </article>
  );
}
