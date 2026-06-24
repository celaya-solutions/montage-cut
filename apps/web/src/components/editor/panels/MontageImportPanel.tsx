"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { loadSessionFromFiles } from "@/lib/montage/load-session";
import { importMontageSession } from "@/lib/montage/import-session";

/**
 * Milestone 1 import entry point: pick an OpenMontage session directory, build an
 * OpenCut project from it via the bridge, and open it in the timeline editor.
 * (The "Run OpenMontage" generation button is deferred to Milestone 2 — OpenMontage
 * ships no prompt->session CLI; see docs/openmontage-bridge.md.)
 */
export function MontageImportPanel() {
	const router = useRouter();
	const inputRef = useRef<HTMLInputElement>(null);
	const [busy, setBusy] = useState(false);

	const handleFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
		const files = Array.from(event.target.files ?? []);
		event.target.value = ""; // allow re-picking the same folder
		if (files.length === 0) return;

		setBusy(true);
		try {
			const { session, fileByRelPath } = await loadSessionFromFiles(files);
			const projectId = await importMontageSession({
				session,
				fileByRelPath,
				onProgress: ({ phase, detail }) =>
					toast.loading(detail ? `${phase} (${detail})` : phase, { id: "montage-import" }),
			});
			toast.success("Imported OpenMontage session", { id: "montage-import" });
			router.push(`/editor/${projectId}`);
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Import failed", {
				id: "montage-import",
			});
		} finally {
			setBusy(false);
		}
	};

	return (
		<>
			<input
				ref={inputRef}
				type="file"
				multiple
				hidden
				onChange={handleFiles}
				// non-standard directory-picker attributes (not in React's input typings)
				{...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
			/>
			<Button
				size="lg"
				variant="outline"
				disabled={busy}
				className="flex px-5 md:px-6"
				onClick={() => inputRef.current?.click()}
			>
				<span className="text-sm font-medium hidden md:block">
					{busy ? "Importing…" : "Import OpenMontage session"}
				</span>
				<span className="text-sm font-medium block md:hidden">
					{busy ? "Importing…" : "Import"}
				</span>
			</Button>
		</>
	);
}
