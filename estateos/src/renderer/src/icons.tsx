/** Curated icon map so the bundle only contains icons we use. Registry entities reference icons by name. */
import type { FluentIcon } from '@fluentui/react-icons'
import {
  Building20Regular, BuildingMultiple20Regular, ShieldKeyhole20Regular, People20Regular, CalendarLtr20Regular, LockClosed20Regular, NumberSymbol20Regular,
  History20Regular, TaskListLtr20Regular, MailInbox20Regular, Alert20Regular, Clock20Regular, DocumentFolder20Regular, Print20Regular, ReceiptMoney20Regular,
  Organization20Regular, Flow20Regular, Map20Regular, PersonStar20Regular, Handshake20Regular, Payment20Regular, Certificate20Regular, PersonAdd20Regular,
  Call20Regular, Door20Regular, ArrowTrending20Regular, PersonCircle20Regular, CalendarMonth20Regular, DocumentSignature20Regular, Money20Regular,
  DismissSquare20Regular, ArrowSwap20Regular, DocumentBulletList20Regular, Key20Regular, VehicleTruckProfile20Regular, Folder20Regular, Box20Regular,
  BuildingRetail20Regular, ClipboardTextLtr20Regular, TableSimple20Regular, Cart20Regular, BoxArrowLeft20Regular, DocumentText20Regular, ArrowReply20Regular,
  DataBarVertical20Regular, BoxArrowUp20Regular, BoxEdit20Regular, ClipboardCheckmark20Regular, Library20Regular, TextBulletListTree20Regular,
  HatGraduation20Regular, ClipboardTask20Regular, Ruler20Regular, DocumentTable20Regular, PeopleTeam20Regular, CalendarCheckmark20Regular, MoneyHand20Regular,
  Wallet20Regular, DocumentOnePage20Regular, Bug20Regular, Timeline20Regular, StackVertical20Regular, VehicleTruckCube20Regular, GasPump20Regular,
  Warning20Regular, ClipboardSearch20Regular, Beaker20Regular, BookNumber20Regular, Target20Regular, Notebook20Regular, BuildingBank20Regular,
  BuildingBankLink20Regular, ArrowRepeatAll20Regular, Laptop20Regular, PersonBoard20Regular, CalendarPerson20Regular, CalendarCancel20Regular, Tag20Regular,
  PeopleCommunity20Regular, Calculator20Regular, WrenchScrewdriver20Regular, Settings20Regular, CheckmarkCircle20Regular, Send20Regular, DismissCircle20Regular,
  ArrowUndo20Regular, PersonArrowRight20Regular, LockOpen20Regular, ArrowSync20Regular, Checkmark20Regular, ErrorCircle20Regular, ArrowSortDown20Regular,
  DocumentAdd20Regular, ArrowDownload20Regular, Home20Regular, Grid20Regular, Board20Regular, DataPie20Regular, Apps20Regular
} from '@fluentui/react-icons'

export const ICONS: Record<string, FluentIcon> = {
  Building: Building20Regular, BuildingMultiple: BuildingMultiple20Regular, ShieldKeyhole: ShieldKeyhole20Regular, People: People20Regular, CalendarLtr: CalendarLtr20Regular,
  LockClosed: LockClosed20Regular, NumberSymbol: NumberSymbol20Regular, History: History20Regular, TaskListLtr: TaskListLtr20Regular, MailInbox: MailInbox20Regular,
  Alert: Alert20Regular, Clock: Clock20Regular, DocumentFolder: DocumentFolder20Regular, Print: Print20Regular, ReceiptMoney: ReceiptMoney20Regular, Organization: Organization20Regular,
  Flow: Flow20Regular, Map: Map20Regular, PersonStar: PersonStar20Regular, Handshake: Handshake20Regular, Payment: Payment20Regular, Certificate: Certificate20Regular,
  PersonAdd: PersonAdd20Regular, Call: Call20Regular, Door: Door20Regular, ArrowTrending: ArrowTrending20Regular, PersonCircle: PersonCircle20Regular, CalendarMonth: CalendarMonth20Regular,
  DocumentSignature: DocumentSignature20Regular, Money: Money20Regular, DismissSquare: DismissSquare20Regular, ArrowSwap: ArrowSwap20Regular, DocumentBulletList: DocumentBulletList20Regular,
  Key: Key20Regular, VehicleTruckProfile: VehicleTruckProfile20Regular, Folder: Folder20Regular, Box: Box20Regular, BuildingRetail: BuildingRetail20Regular,
  ClipboardTextLtr: ClipboardTextLtr20Regular, TableSimple: TableSimple20Regular, Cart: Cart20Regular, BoxArrowLeft: BoxArrowLeft20Regular, DocumentText: DocumentText20Regular,
  ArrowReply: ArrowReply20Regular, DataBarVertical: DataBarVertical20Regular, BoxArrowUp: BoxArrowUp20Regular, BoxEdit: BoxEdit20Regular, ClipboardCheckmark: ClipboardCheckmark20Regular,
  Library: Library20Regular, TextBulletListTree: TextBulletListTree20Regular, HatGraduation: HatGraduation20Regular, ClipboardTask: ClipboardTask20Regular, Ruler: Ruler20Regular,
  DocumentTable: DocumentTable20Regular, PeopleTeam: PeopleTeam20Regular, CalendarCheckmark: CalendarCheckmark20Regular, MoneyHand: MoneyHand20Regular, Wallet: Wallet20Regular,
  DocumentOnePage: DocumentOnePage20Regular, Bug: Bug20Regular, Timeline: Timeline20Regular, StackVertical: StackVertical20Regular, VehicleTruckCube: VehicleTruckCube20Regular,
  GasPump: GasPump20Regular, Warning: Warning20Regular, ClipboardSearch: ClipboardSearch20Regular, Beaker: Beaker20Regular, BookNumber: BookNumber20Regular, Target: Target20Regular,
  Notebook: Notebook20Regular, BuildingBank: BuildingBank20Regular, BuildingBankLink: BuildingBankLink20Regular, ArrowRepeatAll: ArrowRepeatAll20Regular, Laptop: Laptop20Regular,
  PersonBoard: PersonBoard20Regular, CalendarPerson: CalendarPerson20Regular, CalendarCancel: CalendarCancel20Regular, Tag: Tag20Regular, PeopleCommunity: PeopleCommunity20Regular,
  Calculator: Calculator20Regular, WrenchScrewdriver: WrenchScrewdriver20Regular, Settings: Settings20Regular, CheckmarkCircle: CheckmarkCircle20Regular, Send: Send20Regular,
  DismissCircle: DismissCircle20Regular, ArrowUndo: ArrowUndo20Regular, PersonArrowRight: PersonArrowRight20Regular, LockOpen: LockOpen20Regular, ArrowSync: ArrowSync20Regular,
  Checkmark: Checkmark20Regular, ErrorCircle: ErrorCircle20Regular, ArrowSortDown: ArrowSortDown20Regular, DocumentAdd: DocumentAdd20Regular, ArrowDownload: ArrowDownload20Regular,
  Home: Home20Regular, Grid: Grid20Regular, Board: Board20Regular, DataPie: DataPie20Regular, Apps: Apps20Regular
}

export function Icon({ name, ...rest }: { name?: string; className?: string; style?: React.CSSProperties }) {
  const C = (name && ICONS[name]) || Apps20Regular
  return <C {...rest} />
}
