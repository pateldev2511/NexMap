# Import a spreadsheet

Save the sheet as **CSV** and choose it under **Import**. Or copy the rows and paste them
on the canvas. NexMap reads four kinds of list and recognises them by their headings.

## How it goes

1. Put headings in the first row. Use the words in the tables below, and NexMap finds the
   columns by itself.
2. In the Network Designer, press **Import** and choose the file.
3. For devices and links, check the columns. Each field has a list, so you can point it at
   another column. **Devices** and **Links** at the top change what the file is read as.
4. Read the result: how many will be added, which rows are skipped, and which columns are
   not used.
5. Press **Import**.

Import in this order: **devices** first, then **connections**, because a connection needs
both of its devices. Subnets and VLANs can go at any time.

<picture><source media="(prefers-color-scheme: dark)" srcset="images/import-csv-dark.webp"><img src="images/import-csv-light.webp" alt="The import preview for a list of devices: the columns matched to fields, the first rows of the file, and Will import 3 devices"></picture>

## Devices

```csv
name,type,vendor,model,role,location,management_ip,notes
edge-fw,firewall,Fortinet,FortiGate 100F,Edge,Server room,192.0.2.1,
core-sw,switch,Cisco,Catalyst 9300-24T,Core,Server room,192.0.2.2,Replaced in May
front-desk,pc,,,,Reception,192.0.2.20,
```

Only the name is needed. A row without one is skipped. The kind can be the
[name in NexMap](devices.md#every-device), such as `Switch` or `Patch Panel`, or a usual
short form, such as `sw`, `fw`, `ap` or `phone`. Capitals, spaces and dashes don't matter.
An unknown kind becomes a **Node**, and the preview says so.

The devices are placed in rows of eight. Move them, or use
[Tidy up](arrange.md#tidy-up).

## Connections

```csv
source,source_port,target,target_port,type,bandwidth,vlans,mode
edge-fw,port1,core-sw,Gi1/0/1,fiber,10G,"10,20",trunk
core-sw,Gi1/0/2,front-desk,eth0,ethernet,1G,10,access
```

`source` and `target` are the names of devices in your project. Capitals and extra spaces
don't matter. If a name isn't there, or two devices have it, the row is skipped, and NexMap
tells you which ones it could have meant.

A list of VLANs contains commas, so it needs quotes, as above. Spreadsheet programs add
them for you.

## Subnets

```csv
cidr,name,gateway,vlan_id,zone,notes
192.0.2.0/25,Office,192.0.2.1,10,Inside,
192.0.2.128/26,Guests,192.0.2.129,30,Outside,Internet only
```

A file with a `cidr`, `subnet` or `prefix` column is read as an IP plan.

## VLANs

```csv
vlan_id,name,zone
10,Staff,Inside
30,Guests,Outside
```

A file with a `vlan` or `vlan_id` column and no `source`, `target` or address is read as a
list of VLANs. A number outside 1 to 4094 is kept, and shows up in **Validation**.

## Columns for devices

| Fills in | Headings NexMap recognises |
| --- | --- |
| Name | `name`, `device`, `hostname`, `host` |
| Type | `type`, `device_type`, `device_role`, `role`, `kind` |
| Vendor | `vendor`, `manufacturer`, `make` |
| Model | `model`, `model_number`, `model_no`, `device_type` |
| Role | `role`, `device_role`, `function` |
| Location | `location`, `site`, `room`, `rack` |
| Management IP | `management_ip`, `mgmt_ip`, `ip`, `ip_address`, `address`, `primary_ip`, `primary_ip4` |
| Notes | `notes`, `description`, `comment`, `comments` |

## Columns for connections

| Fills in | Headings NexMap recognises |
| --- | --- |
| Name | `name`, `link`, `link_name` |
| Source | `source`, `from`, `a`, `src`, `device_a` |
| Port at the source | `source_interface`, `src_interface`, `a_interface`, `src_iface`, `source_port`, `src_port`, `a_port`, `port_a`, `from_port`, `local_port`, `local_interface` |
| Target | `target`, `to`, `b`, `dst`, `destination`, `device_b` |
| Port at the target | `target_interface`, `dst_interface`, `b_interface`, `dst_iface`, `target_port`, `dst_port`, `b_port`, `port_b`, `to_port`, `destination_port`, `remote_port`, `remote_interface` |
| Type (ethernet, fiber…) | `type`, `link_type`, `media`, `cable` |
| Bandwidth | `bandwidth`, `speed`, `rate` |
| VLANs carried | `vlan`, `vlans`, `vlan_id`, `vlan_ids`, `allowed_vlans`, `tagged_vlans` |
| Native VLAN | `native_vlan`, `native`, `untagged_vlan` |
| Mode: `access` or `trunk` | `mode`, `port_mode`, `switchport_mode` |
| Port-channel | `lacp`, `lag`, `port_channel`, `channel_group` |
| Circuit ID | `circuit_id`, `circuit` |

## Columns for subnets

| Fills in | Headings NexMap recognises |
| --- | --- |
| Range | `cidr`, `subnet`, `prefix`, `network` |
| Name | `name`, `description` |
| Gateway | `gateway`, `gw` |
| VLAN number | `vlan_id`, `vlan`, `vlanid` |
| Zone | `zone`, `site` |
| Notes | `notes`, `comment` |

## Columns for VLANs

Capitals don't matter, and a space or dash is the same as an underscore: `Management IP`
is fine.

| Fills in | Headings NexMap recognises |
| --- | --- |
| VLAN number | `vlan_id`, `vlan`, `vlanid`, `id` |
| Name | `name`, `vlan_name`, `description` |
| Zone | `zone`, `site` |
| Notes | `notes`, `comment` |

## About the file

- Commas, semicolons and tabs all work. NexMap works out which one the file uses. To
  **paste** on the canvas, the rows need commas or tabs, which is what a spreadsheet gives
  you.
- Save it as UTF-8, so that letters such as é and ü survive.
- An Excel file (`.xlsx`) can't be read. Use **Save as → CSV** in your spreadsheet program.
- NexMap's own lists, **CSV · Inventory** and **CSV · Links**, have the right headings.
  Export them from an [example](templates.md) if you would like a template to fill in.

> [!NOTE]
> Importing the same list twice adds everything twice. To correct a list, undo the first
> import and import the new file. To change many devices at once, use
> [NexText](nextext.md) or [select them together](arrange.md#change-several-things-at-once).
