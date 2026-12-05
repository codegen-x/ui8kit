// Violating fixture of the source gate rule trusted-conversion (packages/ui-gates/src/source.mjs): generated html/template
// code (blocks, compose, icons) never converts a string to trusted markup; only orgutils/ builds it (W, Raw, TextHTML).

package blocks

import (
	"html/template"

	"github.com/ui8kit/codegen/generated/htmltemplate/ui"
)

// Card prints the title as markup: an XSS sink.
func Card(title string) (template.HTML, error) {
	return ui.Box(ui.BoxProps{Tag: "section", Children: template.HTML(title)})
}

// Link trusts any address.
func Link(href string) template.URL { return template.URL(href) }
