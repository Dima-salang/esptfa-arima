import { useCallback, useEffect, useState } from "react";
import { KeyRound, Loader2, Pencil, Plus, ServerCog, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getAIModels, createAIModel, deleteAIModel, updateAIModel, type AIModel, type AIModelInput } from "@/lib/api-ai";

type ModelForm = {
  name: string;
  description: string;
  api_key: string;
  is_active: boolean;
};

const emptyForm: ModelForm = {
  name: "",
  description: "",
  api_key: "",
  is_active: true,
};

export default function AdminAIModelsPage() {
  const [models, setModels] = useState<AIModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<AIModel | null>(null);
  const [form, setForm] = useState<ModelForm>(emptyForm);

  const loadModels = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      setModels(await getAIModels());
    } catch (error) {
      console.error("Failed to load AI models:", error);
      setLoadError(true);
      toast.error("Could not load AI model configuration.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadModels();
  }, [loadModels]);

  const openCreateDialog = () => {
    setEditingModel(null);
    setForm(emptyForm);
    setDialogOpen(true);
  };

  const openEditDialog = (model: AIModel) => {
    setEditingModel(model);
    setForm({
      name: model.name,
      description: model.description,
      api_key: "",
      is_active: model.is_active,
    });
    setDialogOpen(true);
  };

  const handleSave = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.name.trim() || !form.description.trim()) {
      toast.error("Enter a model name and description.");
      return;
    }
    if (!editingModel && !form.api_key.trim()) {
      toast.error("An API key is required for a new model.");
      return;
    }

    const payload: AIModelInput = {
      name: form.name.trim(),
      description: form.description.trim(),
      provider: "Google",
      is_active: form.is_active,
      ...(form.api_key ? { api_key: form.api_key } : {}),
    };

    setSaving(true);
    try {
      if (editingModel) {
        await updateAIModel(editingModel.id, payload);
        toast.success("AI model updated.");
      } else {
        await createAIModel(payload);
        toast.success("AI model added.");
      }
      setDialogOpen(false);
      setForm(emptyForm);
      await loadModels();
    } catch (error) {
      console.error("Failed to save AI model:", error);
      toast.error("Could not save the AI model. Check the configuration and try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleActivate = async (model: AIModel) => {
    try {
      await updateAIModel(model.id, { is_active: true });
      toast.success(`${model.name} is now the active model.`);
      await loadModels();
    } catch (error) {
      console.error("Failed to activate AI model:", error);
      toast.error("Could not activate this model.");
    }
  };

  const handleDelete = async (model: AIModel) => {
    if (!globalThis.confirm(`Delete the AI model "${model.name}"?`)) return;
    try {
      await deleteAIModel(model.id);
      toast.success("AI model deleted.");
      await loadModels();
    } catch (error) {
      console.error("Failed to delete AI model:", error);
      toast.error("Could not delete the AI model.");
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-3 flex items-center gap-3">
            <span className="rounded-2xl bg-primary/10 p-3 text-primary"><ServerCog className="h-6 w-6" /></span>
            <h1 className="text-3xl font-black tracking-tight">AI model settings</h1>
          </div>
          <p className="max-w-2xl text-muted-foreground">
            Manage the provider used for generated learning activities. API keys are encrypted at rest and never shown after saving.
          </p>
        </div>
        <Button onClick={openCreateDialog} className="rounded-xl font-bold">
          <Plus className="mr-2 h-4 w-4" /> Add model
        </Button>
      </header>

      <Card className="overflow-hidden rounded-3xl border-border/70 shadow-premium-sm">
        <CardHeader className="border-b border-border/60 bg-muted/20">
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-primary" /> Configured providers
          </CardTitle>
          <CardDescription>Only one model can be active at a time.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex min-h-48 items-center justify-center text-muted-foreground">
              <Loader2 className="mr-3 h-5 w-5 animate-spin" /> Loading model settings…
            </div>
          ) : loadError ? (
            <div className="px-6 py-14 text-center">
              <p className="font-bold">Model settings could not be loaded.</p>
              <Button variant="outline" onClick={() => void loadModels()} className="mt-4 rounded-xl">Try again</Button>
            </div>
          ) : models.length === 0 ? (
            <div className="px-6 py-16 text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                <ServerCog className="h-7 w-7" />
              </div>
              <h2 className="text-lg font-bold">No AI model configured</h2>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                Add a Google AI model to enable remedial activity generation.
              </p>
              <Button onClick={openCreateDialog} variant="outline" className="mt-5 rounded-xl">
                <Plus className="mr-2 h-4 w-4" /> Configure a model
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-border/60">
              {models.map((model) => (
                <li key={model.id} className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-4">
                    <div className={`mt-0.5 rounded-xl p-2.5 ${model.is_active ? "bg-emerald-500/10 text-emerald-700" : "bg-muted text-muted-foreground"}`}>
                      {model.is_active ? <ShieldCheck className="h-5 w-5" /> : <ServerCog className="h-5 w-5" />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-bold">{model.name}</h3>
                        <span className={`rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wider ${model.is_active ? "bg-emerald-500/10 text-emerald-700" : "bg-muted text-muted-foreground"}`}>
                          {model.is_active ? "Active" : "Inactive"}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-semibold text-muted-foreground">{model.provider}</p>
                      <p className="mt-2 max-w-xl text-sm text-muted-foreground">{model.description}</p>
                      <p className="mt-3 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                        <KeyRound className="h-3.5 w-3.5" />
                        {model.has_api_key ? "API key securely stored" : "API key missing"}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 sm:justify-end">
                    {!model.is_active && (
                      <Button variant="outline" size="sm" onClick={() => void handleActivate(model)} className="rounded-lg">
                        Set active
                      </Button>
                    )}
                    <Button variant="ghost" size="icon" aria-label={`Edit ${model.name}`} onClick={() => openEditDialog(model)}>
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" aria-label={`Delete ${model.name}`} onClick={() => void handleDelete(model)} className="text-destructive hover:text-destructive">
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editingModel ? "Edit AI model" : "Add AI model"}</DialogTitle>
            <DialogDescription>
              Provider credentials are never included in the model list or edit form.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="model-name">Model name</Label>
              <Input id="model-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. gemini-2.5-flash" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="model-provider">Provider</Label>
              <Input id="model-provider" value="Google" readOnly aria-readonly="true" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="model-description">Description</Label>
              <textarea
                id="model-description"
                value={form.description}
                onChange={(event) => setForm({ ...form, description: event.target.value })}
                required
                rows={3}
                className="w-full resize-y rounded-xl border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                placeholder="Where this model is used"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="model-api-key">{editingModel ? "Replace API key (optional)" : "API key"}</Label>
              <Input
                id="model-api-key"
                type="password"
                autoComplete="new-password"
                value={form.api_key}
                onChange={(event) => setForm({ ...form, api_key: event.target.value })}
                required={!editingModel}
                placeholder={editingModel ? "Leave blank to keep the current key" : "Enter provider key"}
              />
            </div>
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-border p-3 text-sm font-medium">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(event) => setForm({ ...form, is_active: event.target.checked })}
                className="h-4 w-4 accent-primary"
              />
              Make this the active generation model
            </label>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDialogOpen(false)} disabled={saving}>Cancel</Button>
              <Button type="submit" disabled={saving} className="rounded-lg">
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {editingModel ? "Save changes" : "Add model"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
