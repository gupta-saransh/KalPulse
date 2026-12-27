import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ProfileForm, type ProfileValues } from "../components/ProfileForm.js";
import { Header } from "../components/ui.js";
import { api } from "../lib/api.js";

export function Setup() {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (values: ProfileValues) => api.put("/profile", values),
    onSuccess: () => client.invalidateQueries({ queryKey: ["me"] }),
  });
  return (
    <main className="pb-[calc(var(--bottom)+28px)]">
      <Header title="Set your line"><p className="text-board-dim mt-1">Two minutes now, then it runs itself.</p></Header>
      <div className="pad pt-6">
        <ProfileForm askWeight busy={save.isPending} error={save.error} submitLabel="Start" onSubmit={(v) => save.mutate(v)} />
      </div>
    </main>
  );
}
