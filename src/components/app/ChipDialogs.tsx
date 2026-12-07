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
