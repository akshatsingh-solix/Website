// Sol for CRM as a full page: conversations on the left, the chat on the right.
import { useLocation } from "react-router-dom";
import { SolChat } from "@/components/admin/crm/SolChat";

export default function CrmCopilot() {
  const { state } = useLocation();
  return <SolChat focus={state?.focus || null} />;
}
