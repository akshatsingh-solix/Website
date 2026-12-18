// Contacts: the people on deals and accounts; a name opens the contact, a company opens its account.
import { useNavigate } from "react-router-dom";
import { Contacts } from "@/pages/admin/AdminCrm";
import { useCrm } from "@/components/admin/crm/crmShared";

export default function CrmContacts() {
  const navigate = useNavigate();
  const { nonce } = useCrm();
  return (
    <div data-testid="crm-contacts" key={nonce}>
      <Contacts openCompany={(id) => navigate(`/admin/crm/accounts/${id}`)} openContact={(id) => navigate(`/admin/crm/contacts/${id}`)} />
    </div>
  );
}
