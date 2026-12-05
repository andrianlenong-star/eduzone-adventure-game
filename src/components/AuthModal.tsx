import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { UserProfile, UserRole } from '../shared/types';
import { apiFetch, setAuthToken } from '../utils/api';

interface AuthModalProps {
  initialMode: 'login' | 'register';
  onClose: () => void;
  onAuthenticated: (user: UserProfile, token: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  initialMode,
  onClose,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [schoolName, setSchoolName] = useState('');
  const [role, setRole] = useState<UserRole>('teacher');
  const [resetCode, setResetCode] = useState('');
  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiFetch<{ user: UserProfile; token: string }>(
          '/api/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({ email, password }),
          },
        );
        setAuthToken(res.token);
        onAuthenticated(res.user, res.token);
      } else if (mode === 'register') {
        const res = await apiFetch<{ user: UserProfile; token: string }>(
          '/api/auth/register',
          {
            method: 'POST',
            body: JSON.stringify({ name, email, password, role, schoolName }),
          },
        );
        setAuthToken(res.token);
        onAuthenticated(res.user, res.token);
      } else {
        if (!issuedRecoveryCode) {
          const res = await apiFetch<{ message: string; recoveryCode?: string }>(
            '/api/auth/forgot-password',
            {
              method: 'POST',
              body: JSON.stringify({ email }),
            },
          );
          setInfo(res.message);
          if (res.recoveryCode) {
            setIssuedRecoveryCode(res.recoveryCode);
          }
        } else {
          await apiFetch('/api/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify({
              email,
              code: resetCode,
              newPassword: password,
            }),
          });
          setInfo('Kata sandi berhasil diperbarui. Silakan masuk.');
          setIssuedRecoveryCode('');
          setMode('login');
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Autentikasi EduZone"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup jendela autentikasi"
          className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>

        <h2 className="text-xl font-bold text-slate-900 dark:text-white mb-1">
          {mode === 'login'
            ? 'Masuk ke Portal Guru'
            : mode === 'register'
              ? 'Daftar Akun Guru / Admin'
              : 'Pemulihan Kata Sandi'}
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-5">
          {mode === 'login'
            ? 'Kelola bank soal, kuis, dan arena permainan kelas Anda.'
            : mode === 'register'
              ? 'Buat akun baru untuk mulai menyusun bank soal & permainan 3D.'
              : 'Masukkan email akun Anda untuk membuat kode pemulihan.'}
        </p>

        {error && (
          <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}
        {info && (
          <div className="mb-4 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300">
            {info}
            {issuedRecoveryCode && (
              <div className="mt-1 font-mono font-bold">
                Kode Pemulihan: {issuedRecoveryCode}
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'register' && (
            <>
              <div>
                <label htmlFor="auth-name" className="block text-xs font-semibold mb-1">
                  Nama Lengkap
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: Ibu Siti Rahma, S.Pd"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="auth-role" className="block text-xs font-semibold mb-1">
                    Peran
                  </label>
                  <select
                    id="auth-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value as UserRole)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  >
                    <option value="teacher">Guru SD</option>
                    <option value="admin">Administrator Sekolah</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="auth-school" className="block text-xs font-semibold mb-1">
                    Nama Sekolah
                  </label>
                  <input
                    id="auth-school"
                    type="text"
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    placeholder="SDN 01 Nusantara"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
                  />
                </div>
              </div>
            </>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-semibold mb-1">
              Alamat Email
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="guru@sekolah.sch.id"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
            />
          </div>

          {mode === 'forgot' && issuedRecoveryCode && (
            <div>
              <label htmlFor="auth-reset-code" className="block text-xs font-semibold mb-1">
                Kode Pemulihan
              </label>
              <input
                id="auth-reset-code"
                type="text"
                required
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                placeholder="Masukkan kode pemulihan"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono uppercase"
              />
            </div>
          )}

          {(mode !== 'forgot' || issuedRecoveryCode) && (
            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold mb-1">
                {mode === 'forgot' ? 'Kata Sandi Baru (min. 6 karakter)' : 'Kata Sandi'}
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 6 karakter"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold text-sm transition-colors"
          >
            {loading
              ? 'Memproses...'
              : mode === 'login'
                ? 'Masuk'
                : mode === 'register'
                  ? 'Daftar & Masuk'
                  : issuedRecoveryCode
                    ? 'Simpan Kata Sandi Baru'
                    : 'Buat Kode Pemulihan'}
          </button>
        </form>

        <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
          {mode === 'login' ? (
            <>
              <button
                type="button"
                onClick={() => setMode('register')}
                className="text-blue-600 hover:underline font-medium"
              >
                Belum punya akun? Daftar
              </button>
              <button
                type="button"
                onClick={() => setMode('forgot')}
                className="hover:underline"
              >
                Lupa kata sandi?
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setMode('login')}
              className="text-blue-600 hover:underline font-medium"
            >
              Sudah punya akun? Masuk di sini
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
