// Clean fixture of the source gate rule trusted-conversion (packages/ui-gates/src/source.mjs): markup only from the kit
// primitives (ui.<Part>) and the orgutils writer; text is escaped; a template.HTML(...) in a comment or a string is not code.

package blocks

import (
	"html/template"

	uiutils "github.com/codegen-x/ui8kit/packages/kit-compose/htmltemplate/src/orgutils"
	"github.com/ui8kit/codegen/generated/htmltemplate/ui"
)

const note = "never template.HTML(user input)"

// Card renders the title as text inside a section.
func Card(title string) (template.HTML, error) {
	w := uiutils.NewW()
	{
		w := w.Child()
		w.Text(title)
		w.Close(ui.Box(ui.BoxProps{Tag: "section", Children: w.Markup()}))
	}
	return w.Done()
}
