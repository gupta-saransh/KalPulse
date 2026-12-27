import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { MIN_PASSWORD_LENGTH, type MeDto } from "../../shared/api.js";
import { NeonTube } from "../components/NeonTube.js";
import { Field, FormError } from "../components/ui.js";
import { api } from "../lib/api.js";

export function Login() {
  const client = useQueryClient();
  const status = useQuery({ queryKey: ["status"], queryFn: () => api.get<{ registrationOpen: boolean }>("/auth/status") });
  const [wantsAccount, setWantsAccount] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const isNew = wantsAccount && status.data?.registrationOpen === true;

  const go = useMutation({
    mutationFn: () => api.post<MeDto>(isNew ? "/auth/register" : "/auth/login", { email, password, ...(isNew ? { name } : {}) }),
    onSuccess: (me) => client.setQueryData(["me"], me),
  });

  return (
    <main className="board on-board min-h-dvh flex flex-col justify-end !pb-[calc(var(--bottom)+28px)]">
      <div className="flex-1 flex flex-col justify-center min-h-56">
        <h1 className="sign text-[78px] tracking-tight">KalPulse</h1>
        <div className="mt-3"><NeonTube meals={[320, 540, 180, 610]} target={2000} surge /></div>
      </div>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); go.mutate(); }}>
        {isNew && (
          <Field label="Your name">
            <input className="input" name="name" autoComplete="given-name" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
        <Field label="Email">
          <input className="input" type="email" name="email" autoComplete="username" autoCapitalize="none" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" hint={isNew ? `${MIN_PASSWORD_LENGTH} characters or more. Let your iPhone suggest one.` : undefined}>
          <input className="input" type="password" name="password" autoComplete={isNew ? "new-password" : "current-password"} required
            minLength={isNew ? MIN_PASSWORD_LENGTH : undefined} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <FormError error={go.error} />
        <button className="btn btn-main btn-big" disabled={go.isPending}>{go.isPending ? "One moment" : isNew ? "Create account" : "Log in"}</button>
        {status.data?.registrationOpen && (
          <button type="button" className="btn btn-quiet !text-board-ink" onClick={() => { go.reset(); setWantsAccount(!wantsAccount); }}>
            {isNew ? "I already have an account" : "Create an account"}
          </button>
        )}
      </form>
    </main>
  );
}
