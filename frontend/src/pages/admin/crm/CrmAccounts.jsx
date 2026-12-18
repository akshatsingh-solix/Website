// Accounts: one row per account (a company in one geography); a row opens the account page.
import { useNavigate } from "react-router-dom";
import { Companies } from "@/pages/admin/AdminCrm";
import { useCrm } from "@/components/admin/crm/crmShared";

export default function CrmAccounts() {
  const navigate = useNavigate();
  const { nonce } = useCrm();
  return <div data-testid="crm-accounts" key={nonce}><Companies openCompany={(id) => navigate(`/admin/crm/accounts/${id}`)} /></div>;
}
