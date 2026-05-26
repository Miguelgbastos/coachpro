import React, { useCallback, useEffect, useState } from "react";
import {
  ACCOUNT_PERMISSION_KEYS,
  ACCOUNT_PERMISSION_LABELS,
  DEFAULT_MEMBER_PERMISSIONS,
  type AccountPermissions,
} from "@/src/types/account-members";
import {
  createAccountMember,
  deleteAccountMember,
  fetchAccountMembers,
  updateAccountMember,
  type AccountMemberDto,
} from "@/src/services/account-members-api";
import { showErrorToUser } from "@/src/utils/error-handler";
import { publishNotice } from "@/src/utils/notice-bus";

type FormMode = "create" | "edit" | null;

const emptyForm = (): {
  email: string;
  password: string;
  status: "active" | "disabled";
  permissions: AccountPermissions;
} => ({
  email: "",
  password: "",
  status: "active",
  permissions: { ...DEFAULT_MEMBER_PERMISSIONS },
});

export const AccountMembersPanel: React.FC = () => {
  const [members, setMembers] = useState<AccountMemberDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formMode, setFormMode] = useState<FormMode>(null);
  const [editingMember, setEditingMember] = useState<AccountMemberDto | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await fetchAccountMembers();
      setMembers(rows);
    } catch (error) {
      showErrorToUser(error, "Erro ao carregar usuários");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const handleOpenCreate = () => {
    setFormMode("create");
    setEditingMember(null);
    setForm(emptyForm());
    setFormError(null);
  };

  const handleOpenEdit = (member: AccountMemberDto) => {
    if (member.role === "owner") return;
    setFormMode("edit");
    setEditingMember(member);
    setForm({
      email: member.memberEmail,
      password: "",
      status: member.status,
      permissions: { ...member.permissions },
    });
    setFormError(null);
  };

  const handleCloseForm = () => {
    if (submitting) return;
    setFormMode(null);
    setEditingMember(null);
    setForm(emptyForm());
    setFormError(null);
  };

  const handleTogglePermission = (key: keyof AccountPermissions) => {
    setForm((prev) => ({
      ...prev,
      permissions: {
        ...prev.permissions,
        [key]: !prev.permissions[key],
      },
    }));
  };

  const handleSubmit = async () => {
    setFormError(null);
    setSubmitting(true);
    try {
      if (formMode === "create") {
        await createAccountMember({
          email: form.email.trim(),
          password: form.password,
          permissions: form.permissions,
        });
        publishNotice({
          title: "Usuário criado",
          message: "O membro já pode entrar com e-mail e senha na tela de login.",
        });
      } else if (formMode === "edit" && editingMember) {
        await updateAccountMember(editingMember.id, {
          permissions: form.permissions,
          status: form.status,
          password: form.password.trim() ? form.password : undefined,
        });
        publishNotice({
          title: "Usuário atualizado",
          message: "As permissões foram guardadas.",
        });
      }
      handleCloseForm();
      await loadMembers();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Não foi possível guardar.";
      setFormError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (member: AccountMemberDto) => {
    if (member.role === "owner") return;
    const confirmed = window.confirm(
      `Remover o usuário ${member.memberEmail}? Esta ação não pode ser desfeita.`,
    );
    if (!confirmed) return;

    setSubmitting(true);
    try {
      await deleteAccountMember(member.id);
      publishNotice({
        title: "Usuário removido",
        message: "O acesso foi revogado.",
      });
      await loadMembers();
    } catch (error) {
      showErrorToUser(error, "Erro ao remover usuário");
    } finally {
      setSubmitting(false);
    }
  };

  const memberRows = members.filter((m) => m.role !== "owner");
  const ownerRow = members.find((m) => m.role === "owner");

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider">
            Usuários da conta
          </h3>
          <p className="text-sm text-slate-400 mt-1">
            Crie membros com e-mail e senha. Eles entram pela tela normal de login.
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenCreate}
          className="px-4 py-2 text-sm font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/20 transition-colors"
          aria-label="Adicionar usuário membro"
        >
          + Adicionar usuário
        </button>
      </div>

      {ownerRow ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3">
          <p className="text-sm text-slate-200">
            <span className="font-semibold text-emerald-400">Administrador:</span>{" "}
            {ownerRow.memberEmail}
          </p>
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-slate-400">Carregando usuários...</p>
      ) : memberRows.length === 0 ? (
        <div className="p-6 text-center bg-[#0a0d12] rounded-xl border-2 border-dashed border-slate-800/80">
          <p className="text-sm text-slate-500">Nenhum usuário membro criado ainda.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {memberRows.map((member) => (
            <div
              key={member.id}
              className="p-4 sm:p-5 bg-[#161b22] border border-slate-800/80 rounded-xl shadow-sm"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-slate-200">{member.memberEmail}</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Status:{" "}
                    <span
                      className={
                        member.status === "active"
                          ? "text-emerald-400 font-semibold"
                          : "text-amber-400 font-semibold"
                      }
                    >
                      {member.status === "active" ? "Ativo" : "Desativado"}
                    </span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenEdit(member)}
                    className="px-3 py-1.5 text-xs font-bold text-emerald-400 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/10"
                    aria-label={`Editar ${member.memberEmail}`}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(member)}
                    disabled={submitting}
                    className="px-3 py-1.5 text-xs font-bold text-red-400 border border-red-500/30 rounded-lg hover:bg-red-500/10 disabled:opacity-60"
                    aria-label={`Remover ${member.memberEmail}`}
                  >
                    Remover
                  </button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {ACCOUNT_PERMISSION_KEYS.filter((key) => member.permissions[key]).map(
                  (key) => (
                    <span
                      key={key}
                      className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300"
                    >
                      {ACCOUNT_PERMISSION_LABELS[key]}
                    </span>
                  ),
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {formMode ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-member-form-title"
        >
          <div className="w-full max-w-lg bg-[#161b22] border border-slate-800 rounded-2xl shadow-xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto">
            <h4
              id="account-member-form-title"
              className="text-lg font-bold text-slate-100 mb-4"
            >
              {formMode === "create" ? "Novo usuário membro" : "Editar usuário membro"}
            </h4>

            {formMode === "create" ? (
              <label className="block mb-4">
                <span className="text-xs font-semibold text-slate-400 uppercase">E-mail</span>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0a0d12] px-3 py-2 text-sm text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  autoComplete="off"
                  aria-label="E-mail do membro"
                />
              </label>
            ) : (
              <p className="mb-4 text-sm text-slate-300">
                E-mail: <span className="font-semibold">{form.email}</span>
              </p>
            )}

            <label className="block mb-4">
              <span className="text-xs font-semibold text-slate-400 uppercase">
                {formMode === "create" ? "Senha" : "Nova senha (opcional)"}
              </span>
              <input
                type="password"
                value={form.password}
                onChange={(e) => setForm((prev) => ({ ...prev, password: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0a0d12] px-3 py-2 text-sm text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                autoComplete="new-password"
                aria-label="Senha do membro"
              />
            </label>

            {formMode === "edit" ? (
              <label className="block mb-4">
                <span className="text-xs font-semibold text-slate-400 uppercase">Status</span>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      status: e.target.value as "active" | "disabled",
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-[#0a0d12] px-3 py-2 text-sm text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  aria-label="Status do membro"
                >
                  <option value="active">Ativo</option>
                  <option value="disabled">Desativado</option>
                </select>
              </label>
            ) : null}

            <fieldset className="mb-4 border border-slate-800 rounded-xl p-4">
              <legend className="px-2 text-xs font-semibold text-slate-400 uppercase">
                Permissões
              </legend>
              <div className="space-y-2 mt-2">
                {ACCOUNT_PERMISSION_KEYS.map((key) => (
                  <label
                    key={key}
                    className="flex items-center gap-3 text-sm text-slate-300 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={form.permissions[key]}
                      onChange={() => handleTogglePermission(key)}
                      className="rounded border-slate-600 text-emerald-500 focus:ring-emerald-500"
                    />
                    {ACCOUNT_PERMISSION_LABELS[key]}
                  </label>
                ))}
              </div>
            </fieldset>

            {formError ? (
              <p className="mb-4 text-sm text-red-400" role="alert">
                {formError}
              </p>
            ) : null}

            <div className="flex flex-wrap gap-2 justify-end">
              <button
                type="button"
                onClick={handleCloseForm}
                disabled={submitting}
                className="px-4 py-2 text-sm font-medium text-slate-300 border border-slate-700 rounded-lg hover:bg-slate-800 disabled:opacity-60"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={submitting}
                className="px-4 py-2 text-sm font-bold text-white bg-emerald-500 rounded-lg hover:bg-emerald-600 disabled:opacity-60"
              >
                {submitting ? "A guardar..." : "Guardar"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
