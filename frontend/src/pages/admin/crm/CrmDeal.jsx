// One deal, full page.
import { useParams } from "react-router-dom";
import { DealWorkspace } from "@/components/admin/crm/DealWorkspace";

export default function CrmDeal() {
  const { id } = useParams();
  return <DealWorkspace key={id} dealId={id} />;
}
