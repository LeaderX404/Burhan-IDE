package main

import (
	"encoding/binary"
	"unicode/utf16"
)

const dialogFeed = 2201
const dialogNotify = 2202

// Standard Win32 DLGTEMPLATE, followed by DWORD-aligned DLGITEMTEMPLATE records.
func updateDialogTemplate() []byte {
	var buf []byte
	word := func(value uint16) { buf = binary.LittleEndian.AppendUint16(buf, value) }
	dword := func(value uint32) { buf = binary.LittleEndian.AppendUint32(buf, value) }
	label := func(s string) {
		for _, value := range utf16.Encode([]rune(s)) {
			word(value)
		}
		word(0)
	}
	const dialogWidth, dialogHeight = 320, 115
	const childVisible, tabStop = 0x50000000, 0x00010000
	const rtlText = 0x00002000
	const staticClass, editClass, buttonClass = 0x82, 0x81, 0x80
	dword(0x80C808C0) // WS_POPUP | WS_CAPTION | WS_SYSMENU | DS_MODALFRAME | DS_SETFONT | DS_CENTER
	dword(0)
	word(6)
	for _, value := range []uint16{0, 0, dialogWidth, dialogHeight, 0, 0} {
		word(value)
	}
	label("إعدادات التحديث")
	word(9)
	label("Segoe UI")
	item := func(style, extended uint32, x, y, w, h, id, class uint16, name string) {
		for len(buf)%4 != 0 {
			buf = append(buf, 0)
		}
		dword(childVisible | style)
		dword(extended)
		for _, value := range []uint16{x, y, w, h, id, 0xffff, class} {
			word(value)
		}
		label(name)
		word(0)
	}
	item(2, rtlText, 12, 11, 296, 11, 0xffff, staticClass, "عنوان موجز تحديث HTTPS موثوق")
	item(0x80|tabStop, 0x200, 12, 25, 296, 14, dialogFeed, editClass, "")
	item(0x23|tabStop, rtlText, 12, 45, 296, 14, dialogNotify, buttonClass, "أبلغني عند فتح المحرّر إذا توفر إصدار أحدث")
	item(2, rtlText, 12, 63, 296, 11, 0xffff, staticClass, "التنبيه لا ينزّل أو يثبّت التحديث. اترك الرابط فارغًا لتعطيل الفحص.")
	item(0|tabStop, rtlText, 194, 88, 54, 15, 2, buttonClass, "إلغاء")
	item(1|tabStop, rtlText, 254, 88, 54, 15, 1, buttonClass, "حفظ")
	return buf
}
