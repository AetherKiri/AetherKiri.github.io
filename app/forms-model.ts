type InputField = {
  id: string;
  type: "input" | "textarea" | "dropdown" | "checkboxes";
  label: string;
  description: string;
  placeholder: string;
  required: boolean;
  options?: string[];
  requiredOptions?: string[];
};
export type FormField = InputField | { type: "markdown"; value: string };

export interface IssueTemplate {
  id: string;
  name: string;
  description: string;
  titlePrefix: string;
  issueType: string | null;
  labels: string[];
  assignees: string[];
  fields: FormField[];
}

export interface FormsManifest {
  version: string;
  templates: IssueTemplate[];
}

export interface Receipt {
  id: string;
  status: "pending" | "published" | "failed";
  issueNumber: number | null;
}

export const formAction = "aether_feedback";
export const issueTitleLimit = 200;
export const fieldLimit = 12_000;
export const issueBodyLimit = 50_000;
export const requestByteLimit = 220_000;
export const receiptIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
