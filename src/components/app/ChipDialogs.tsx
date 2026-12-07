import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { customersFn, customerIdentityFn } from "@/lib/api/customers.functions";
import { normalizeDocument } from "@/lib/customer-rules";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { chipOptionsFn, saveChipFn, chipActionFn, chipHistoryFn, discardChipFn, revertInactiveChipFn, disposalReasonsFn } from "@/lib/api/chips.functions";
import {
  ACTION_LABELS,
  CHIP_LABELS,
  activationDeadline,
  formatLocalDate,
  todayBR,
  type ChipAction,
  type ChipRow,
} from "@/lib/chip-rules";
import { formatDateTimeBR } from "@/lib/datetime";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
} from "@/components/ui/alert-dialog";
type Options = Awaited<ReturnType<typeof chipOptionsFn>>;

export function ChipFormDialog({
  initial,
  options,
  onClose,
  onSaved,
}: {
  initial: ChipRow | null;
  options: Options;
  onClose: () => void;
  onSaved: () => void;
}) {
  const save = useServerFn(saveChipFn);
  const list=useServerFn(customersFn), identity=useServerFn(customerIdentityFn);
  const [customer,setCustomer]=useState(initial?.client_id??"none");
  const [customerQ,setCustomerQ]=useState("");
  const [customerPage,setCustomerPage]=useState(0);
  const [selectedLabel,setSelectedLabel]=useState("");
  const changed=customer!==(initial?.client_id??"none");
  const current=useQuery({queryKey:["customer-identity",initial?.client_id],queryFn:()=>identity({data:{id:initial!.client_id!}}),enabled:!!initial?.client_id});
  const results=useQuery({queryKey:["customer-options",customerQ,customerPage],queryFn:()=>list({data:{q:/^[0-9./ -]+$/.test(customerQ)?normalizeDocument(customerQ):customerQ.trim(),status:"ativos",page:customerPage}})});
  const [f, setF] = useState({
    ...(initial ? { id: initial.id, revision: initial.revision } : {}),
    msisdn: initial?.msisdn ?? "",
    iccid: initial?.iccid ?? "",
    imei: initial?.imei ?? "",
    supplier_id: initial?.supplier_id ?? "",
    carrier_id: initial?.carrier_id ?? "",
    purchase_date: initial?.purchase_date ?? "",
    activation_deadline_override: initial?.activation_deadline_override ?? "",
    activation_date: initial?.activation_date ?? "",
    vehicle_model: initial?.vehicle_model ?? "",
    vehicle_plate: initial?.vehicle_plate ?? "",
    notes: initial?.notes ?? "",
  });
