import { useState, type FormEvent } from "react";
import { useCreateTask, useSuggestTask } from "../api/tasks.ts";
import { fieldErrorsOf } from "../lib/api.ts";
import type { TaskSuggestion } from "../lib/types.ts";
import { Button } from "./ui/Button.tsx";
import { FormError, TextAreaField, TextField } from "./ui/Field.tsx";
import { InfoIcon, SparklesIcon } from "./ui/icons.tsx";
import { errorMessage } from "./ui/States.tsx";
import { useToast } from "./ui/Toast.tsx";

const INPUT_MAX = 1000;

/**
 * Natural-language input → optional AI suggestion shown as editable fields → save.
 * Saving without a suggestion lets the server derive the title from the input.
 */
export function CreateTaskPanel() {
  const toast = useToast();
  const suggest = useSuggestTask();
  const create = useCreateTask();
  const [input, setInput] = useState("");
  const [draft, setDraft] = useState<{ title: string; description: string; aiUsed: boolean } | null>(null);

  const reset = () => {
    setInput("");
    setDraft(null);
    suggest.reset();
    create.reset();
  };

  const requestSuggestion = () => {
    if (!input.trim()) return;
    create.reset();
    suggest.mutate(input, {
      onSuccess: (s: TaskSuggestion) => setDraft({ title: s.title, description: s.description ?? "", aiUsed: s.aiUsed }),
    });
  };

  const save = (e?: FormEvent) => {
    e?.preventDefault();
    if (!input.trim()) return;
    create.mutate(
      draft ? { naturalLanguageInput: input, title: draft.title, description: draft.description || null } : { naturalLanguageInput: input },
      {
        onSuccess: (task) => {
          toast(`Added “${task.title}”`, "success");
          reset();
        },
      },
    );
  };

  const fields = { ...fieldErrorsOf(suggest.error), ...fieldErrorsOf(create.error) };
  const otherError = [suggest.error, create.error].find((err) => err && !Object.keys(fieldErrorsOf(err)).length);
  const busy = suggest.isPending || create.isPending;

  return (
    <section aria-labelledby="new-task-heading" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 id="new-task-heading" className="text-sm font-semibold text-slate-900">
        New task
      </h2>
      <form onSubmit={save} className="mt-3 space-y-4" noValidate>
        <TextAreaField
          label="Describe the task"
          hideLabel
          rows={2}
          maxLength={INPUT_MAX}
          placeholder="e.g. Write the Q4 finance report with charts and send it to Maria by Friday"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              save();
            }
          }}
          errors={fields.naturalLanguageInput}
          hint={input.length > INPUT_MAX * 0.8 ? `${input.length}/${INPUT_MAX} characters` : undefined}
        />

        {draft && (
          <div className="space-y-4 rounded-xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-200">
            {!draft.aiUsed && (
              <p className="flex items-start gap-2 text-xs text-slate-500">
                <InfoIcon className="mt-px shrink-0" />
                AI suggestions aren't available right now, so this is a tidied-up version of what you typed. Edit as needed.
              </p>
            )}
            <TextField
              label="Title"
              value={draft.title}
              maxLength={200}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              errors={fields.title}
            />
            <TextAreaField
              label="Description"
              rows={4}
              maxLength={2000}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              errors={fields.description}
              hint="Optional"
            />
          </div>
        )}

        <FormError messages={[otherError ? errorMessage(otherError) : undefined, ...(fields._root ?? [])]} />

        <div className="flex flex-wrap items-center gap-2">
          {draft ? (
            <>
              <Button type="submit" variant="primary" loading={create.isPending} disabled={busy || !draft.title.trim()}>
                Save task
              </Button>
              <Button icon={<SparklesIcon />} onClick={requestSuggestion} loading={suggest.isPending} disabled={busy || !input.trim()}>
                Suggest again
              </Button>
              <Button variant="ghost" onClick={() => { setDraft(null); suggest.reset(); create.reset(); }} disabled={busy}>
                Discard suggestion
              </Button>
            </>
          ) : (
            <>
              <Button icon={<SparklesIcon />} onClick={requestSuggestion} loading={suggest.isPending} disabled={busy || !input.trim()}>
                Suggest title &amp; description
              </Button>
              <Button type="submit" variant="primary" loading={create.isPending} disabled={busy || !input.trim()}>
                Add task
              </Button>
            </>
          )}
          <span className="ml-auto hidden text-xs text-slate-400 sm:inline">Ctrl/⌘ + Enter to save</span>
        </div>
      </form>
    </section>
  );
}
