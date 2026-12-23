# Copyright (C) 2026 Dhia Ben Hamouda
# SPDX-License-Identifier: AGPL-3.0-only
"""A stand-in for the desktop's notification service. Prints "<title>\t<app>" for each one."""
from gi.repository import Gio, GLib

INTERFACE = """<node><interface name="org.freedesktop.Notifications">
<method name="Notify"><arg type="s" direction="in"/><arg type="u" direction="in"/><arg type="s" direction="in"/>
<arg type="s" direction="in"/><arg type="s" direction="in"/><arg type="as" direction="in"/><arg type="a{sv}" direction="in"/>
<arg type="i" direction="in"/><arg type="u" direction="out"/></method>
<method name="CloseNotification"><arg type="u" direction="in"/></method>
<method name="GetCapabilities"><arg type="as" direction="out"/></method>
<method name="GetServerInformation"><arg type="s" direction="out"/><arg type="s" direction="out"/>
<arg type="s" direction="out"/><arg type="s" direction="out"/></method></interface></node>"""


def on_call(_bus, _sender, _path, _interface, method, arguments, call):
    if method == 'Notify':
        values = arguments.unpack()
        print(values[3], values[6].get('desktop-entry'), sep='\t', flush=True)
        call.return_value(GLib.Variant('(u)', (1,)))
    elif method == 'GetCapabilities':
        call.return_value(GLib.Variant('(as)', (['body', 'actions'],)))
    elif method == 'GetServerInformation':
        call.return_value(GLib.Variant('(ssss)', ('test', 'test', '1', '1.2')))
    else:
        call.return_value(None)


def on_bus(bus, _name):
    interface = Gio.DBusNodeInfo.new_for_xml(INTERFACE).interfaces[0]
    bus.register_object('/org/freedesktop/Notifications', interface, on_call, None, None)


Gio.bus_own_name(Gio.BusType.SESSION, 'org.freedesktop.Notifications', 0, on_bus, lambda *_: print('ready', flush=True), None)
GLib.MainLoop().run()
