import {
  ArrowLeft,
  Bell,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock,
  CreditCard,
  Ellipsis,
  FileText,
  MapPin,
  Menu,
  Minus,
  Package,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Scissors,
  Search,
  Settings,
  Timer,
  Trash2,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

const ICONS = {
  "arrow-left": ArrowLeft,
  bell: Bell,
  calendar: Calendar,
  check: Check,
  "chevron-down": ChevronDown,
  "chevron-left": ChevronLeft,
  "chevron-right": ChevronRight,
  "circle-dollar-sign": CircleDollarSign,
  clock: Clock,
  "credit-card": CreditCard,
  ellipsis: Ellipsis,
  "file-text": FileText,
  "map-pin": MapPin,
  menu: Menu,
  minus: Minus,
  package: Package,
  pencil: Pencil,
  plus: Plus,
  receipt: Receipt,
  "refresh-cw": RefreshCw,
  scissors: Scissors,
  search: Search,
  settings: Settings,
  timer: Timer,
  "trash-2": Trash2,
  "user-plus": UserPlus,
  users: Users,
  x: X,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 18,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  const LucideIconComponent = ICONS[name];
  return <LucideIconComponent size={size} className={className} aria-hidden="true" />;
}
