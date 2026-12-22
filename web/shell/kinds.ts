import { AppWindow, Atom, FileText, FileType, Package, PenTool, type LucideIcon } from 'lucide-react'
import type { RoomSummary } from '../../src/platform'

export const kindIcons: Record<RoomSummary['kind'], LucideIcon> = { document: FileText, board: PenTool, html: AppWindow, react: Atom, markdown: FileType, bundle: Package }
